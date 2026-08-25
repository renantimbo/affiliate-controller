"""OAuth 2.0 unificado: login no app + acesso Google Ads (+ PKCE)."""

import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import requests
from google_auth_oauthlib.flow import Flow

from . import auth_repo, connections_repo, google_ads
from .config import auth_oauth_redirect_uri, frontend_url, google_ads_settings
from .database import get_conn

SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    "https://www.googleapis.com/auth/adwords",
]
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
    uri = redirect_uri or auth_oauth_redirect_uri()
    return Flow.from_client_config(_client_config(uri), scopes=SCOPES, redirect_uri=uri)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _ensure_app_credentials() -> None:
    missing = [k for k in ("developer_token", "client_id", "client_secret") if not google_ads_settings().get(k)]
    if missing:
        raise ValueError(f"Configure no .env: {', '.join(f'GOOGLE_ADS_{k.upper()}' for k in missing)}")


def create_authorization_url(mode: str = "login", user_id: int | None = None) -> str:
    _ensure_app_credentials()
    if mode not in ("login", "link"):
        raise ValueError("Modo OAuth inválido.")
    if mode == "link" and not user_id:
        raise ValueError("Sessão necessária para vincular outra conta.")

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
            "INSERT INTO oauth_states (state, expires_at, code_verifier, mode, user_id) VALUES (?, ?, ?, ?, ?)",
            (oauth_state, expires, code_verifier, mode, user_id),
        )
        conn.commit()
    return url


def _consume_state(state: str) -> tuple[bool, str, str, int | None]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT expires_at, code_verifier, mode, user_id FROM oauth_states WHERE state = ?",
            (state,),
        ).fetchone()
        if not row:
            return False, "", "login", None
        if row["expires_at"] < _now_iso():
            conn.execute("DELETE FROM oauth_states WHERE state = ?", (state,))
            conn.commit()
            return False, "", "login", None
        code_verifier = row["code_verifier"] or ""
        mode = row["mode"] or "login"
        user_id = row["user_id"]
        conn.execute("DELETE FROM oauth_states WHERE state = ?", (state,))
        conn.commit()
    if not code_verifier:
        return False, "", mode, user_id
    return True, code_verifier, mode, user_id


def _fetch_google_profile(access_token: str) -> dict:
    res = requests.get(
        "https://www.googleapis.com/oauth2/v2/userinfo",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=15,
    )
    if not res.ok:
        raise ValueError("Não foi possível obter o perfil Google.")
    data = res.json()
    picture = data.get("picture") or ""
    if picture and "googleusercontent.com" in picture and "=s" not in picture:
        picture = f"{picture}=s96-c"
    return {
        "sub": data.get("id") or data.get("sub") or "",
        "email": data.get("email") or "",
        "name": data.get("name") or "",
        "picture": picture,
    }


def handle_callback(code: str, state: str) -> str:
    ok, code_verifier, mode, link_user_id = _consume_state(state)
    if not ok:
        raise ValueError("State OAuth inválido ou expirado. Tente novamente.")

    flow = _flow()
    try:
        flow.fetch_token(code=code, code_verifier=code_verifier)
    except Warning as exc:
        if "adwords" not in str(exc):
            raise
        raise ValueError(
            "Você não marcou a permissão do Google Ads na tela de autorização do Google. "
            "Tente novamente e, na tela de consentimento, marque a opção \"Ver, editar, criar ou excluir "
            "suas contas do Google Ads, campanhas e relatórios\" antes de continuar."
        ) from exc
    creds = flow.credentials
    if not creds or not creds.refresh_token:
        raise ValueError(
            "Google não retornou refresh_token. Revogue o acesso em myaccount.google.com/permissions e tente de novo."
        )

    profile = _fetch_google_profile(creds.token or "")
    if not profile["sub"]:
        raise ValueError("Perfil Google inválido.")

    if mode == "link":
        if not link_user_id:
            raise ValueError("Sessão expirada ao vincular conta. Faça login e tente de novo.")
        user = auth_repo.get_user(link_user_id)
        if not user:
            raise ValueError("Usuário não encontrado.")
        session_token = None
    else:
        user = auth_repo.upsert_user(profile["sub"], profile["email"], profile["name"], profile["picture"])
        session_token = auth_repo.create_session(user["id"])

    connection = connections_repo.upsert_connection(
        user["id"], profile["sub"], profile["email"], creds.refresh_token
    )
    try:
        cache = google_ads.discover_accounts(creds.refresh_token)
        connections_repo.save_accounts_cache(connection["id"], user["id"], cache)
    except Exception:
        pass

    base = frontend_url().rstrip("/")
    if mode == "link":
        return f"{base}/?section=googleads&sub=contas&link=success"
    return f"{base}/?auth=success&token={quote(session_token)}"


def frontend_error_url(message: str) -> str:
    base = frontend_url().rstrip("/")
    return f"{base}/?auth=error&msg={quote(message[:240])}"
