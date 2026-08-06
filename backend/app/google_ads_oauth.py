"""Fluxo OAuth 2.0 do Google Ads (authorization code + PKCE) e persistência da conexão."""

import secrets
from datetime import datetime, timedelta, timezone

from google_auth_oauthlib.flow import Flow

from .config import frontend_url, google_ads_oauth_redirect_uri, google_ads_settings
from .crypto_util import decrypt, encrypt
from .database import get_conn

SCOPES = ["https://www.googleapis.com/auth/adwords"]
STATE_TTL_MINUTES = 10


def _client_config(redirect_uri: str) -> dict:
    s = google_ads_settings()
    return {
        "web": {
            "client_id": s["client_id"],
            "client_secret": s["client_secret"],
            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "redirect_uris": [redirect_uri],
        }
    }


def _flow(redirect_uri: str | None = None) -> Flow:
    uri = redirect_uri or google_ads_oauth_redirect_uri()
    return Flow.from_client_config(_client_config(uri), scopes=SCOPES, redirect_uri=uri)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def create_authorization_url() -> str:
    """Gera URL de consentimento Google; persiste state e code_verifier (PKCE)."""
    state = secrets.token_urlsafe(32)
    flow = _flow()
    url, returned_state = flow.authorization_url(
        access_type="offline",
        include_granted_scopes="true",
        prompt="consent",
        state=state,
    )
    oauth_state = returned_state or state
    code_verifier = flow.code_verifier or ""
    if not code_verifier:
        raise ValueError("Falha ao gerar code_verifier OAuth (PKCE).")

    expires = (datetime.now(timezone.utc) + timedelta(minutes=STATE_TTL_MINUTES)).replace(microsecond=0).isoformat()
    with get_conn() as conn:
        conn.execute("DELETE FROM oauth_states WHERE expires_at < ?", (_now_iso(),))
        conn.execute(
            "INSERT INTO oauth_states (state, expires_at, code_verifier) VALUES (?, ?, ?)",
            (oauth_state, expires, code_verifier),
        )
        conn.commit()
    return url


def _consume_state(state: str) -> tuple[bool, str]:
    """Valida state anti-CSRF e devolve o code_verifier salvo no /oauth/start."""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT expires_at, code_verifier FROM oauth_states WHERE state = ?",
            (state,),
        ).fetchone()
        if not row:
            return False, ""
        if row["expires_at"] < _now_iso():
            conn.execute("DELETE FROM oauth_states WHERE state = ?", (state,))
            conn.commit()
            return False, ""
        code_verifier = row["code_verifier"] or ""
        conn.execute("DELETE FROM oauth_states WHERE state = ?", (state,))
        conn.commit()
    if not code_verifier:
        return False, ""
    return True, code_verifier


def handle_callback(code: str, state: str) -> dict:
    """Troca o code por refresh_token e grava a conexão criptografada."""
    ok, code_verifier = _consume_state(state)
    if not ok:
        raise ValueError("State OAuth inválido ou expirado. Tente conectar novamente.")

    flow = _flow()
    flow.fetch_token(code=code, code_verifier=code_verifier)
    creds = flow.credentials
    if not creds or not creds.refresh_token:
        raise ValueError("Google não retornou refresh_token. Revogue o acesso em myaccount.google.com/permissions e tente de novo.")

    email = _fetch_user_email(creds.token)
    save_connection(creds.refresh_token, email)
    return {"email": email}


def _fetch_user_email(access_token: str | None) -> str:
    if not access_token:
        return ""
    try:
        import requests

        res = requests.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=15,
        )
        if res.ok:
            return res.json().get("email") or ""
    except Exception:
        pass
    return ""


def save_connection(refresh_token: str, email: str = "") -> None:
    encrypted = encrypt(refresh_token)
    now = _now_iso()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO google_ads_connection (id, refresh_token, email, connected_at)
            VALUES (1, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              refresh_token = excluded.refresh_token,
              email = excluded.email,
              connected_at = excluded.connected_at
            """,
            (encrypted, email, now),
        )
        conn.commit()


def get_connection() -> dict | None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT refresh_token, email, connected_at FROM google_ads_connection WHERE id = 1"
        ).fetchone()
    if not row:
        return None
    return {
        "email": row["email"] or "",
        "connectedAt": row["connected_at"],
    }


def get_refresh_token() -> str:
    """Refresh token OAuth do banco; string vazia se não conectado."""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT refresh_token FROM google_ads_connection WHERE id = 1"
        ).fetchone()
    if not row:
        return ""
    return decrypt(row["refresh_token"])


def disconnect() -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM google_ads_connection WHERE id = 1")
        conn.commit()


def frontend_success_url() -> str:
    base = frontend_url().rstrip("/")
    return f"{base}/?tab=googleads&google_ads=connected"


def frontend_error_url(message: str) -> str:
    from urllib.parse import quote

    base = frontend_url().rstrip("/")
    return f"{base}/?tab=googleads&google_ads=error&msg={quote(message[:200])}"
