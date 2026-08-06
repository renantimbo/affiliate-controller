"""Conexões Google Ads por usuário (múltiplas contas Google)."""

import json
from datetime import datetime, timezone

from .crypto_util import decrypt, encrypt
from .database import get_conn

EMPTY_CACHE = {"mccs": [], "accountsByMcc": {}}


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def upsert_connection(user_id: int, google_sub: str, google_email: str, refresh_token: str) -> dict:
    encrypted = encrypt(refresh_token)
    now = _now_iso()
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id FROM google_ads_connections WHERE user_id = ? AND google_sub = ?",
            (user_id, google_sub),
        ).fetchone()
        if row:
            conn.execute(
                """
                UPDATE google_ads_connections
                SET google_email = ?, refresh_token = ?, connected_at = ?
                WHERE id = ?
                """,
                (google_email, encrypted, now, row["id"]),
            )
            conn_id = row["id"]
        else:
            cur = conn.execute(
                """
                INSERT INTO google_ads_connections
                  (user_id, google_sub, google_email, refresh_token, accounts_cache, connected_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (user_id, google_sub, google_email, encrypted, json.dumps(EMPTY_CACHE), now),
            )
            conn_id = cur.lastrowid
        conn.commit()
    return get_connection(conn_id, user_id)


def get_connection(connection_id: int, user_id: int) -> dict | None:
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT id, user_id, google_sub, google_email, refresh_token, accounts_cache, connected_at
            FROM google_ads_connections WHERE id = ? AND user_id = ?
            """,
            (connection_id, user_id),
        ).fetchone()
    if not row:
        return None
    return _row_to_dict(row)


def list_connections(user_id: int) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, user_id, google_sub, google_email, refresh_token, accounts_cache, connected_at
            FROM google_ads_connections WHERE user_id = ?
            ORDER BY connected_at DESC
            """,
            (user_id,),
        ).fetchall()
    return [_row_to_dict(r) for r in rows]


def get_refresh_token(connection_id: int, user_id: int) -> str:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT refresh_token FROM google_ads_connections WHERE id = ? AND user_id = ?",
            (connection_id, user_id),
        ).fetchone()
    if not row:
        raise ValueError("Conexão não encontrada.")
    return decrypt(row["refresh_token"])


def save_accounts_cache(connection_id: int, user_id: int, cache: dict) -> None:
    with get_conn() as conn:
        conn.execute(
            "UPDATE google_ads_connections SET accounts_cache = ? WHERE id = ? AND user_id = ?",
            (json.dumps(cache), connection_id, user_id),
        )
        conn.commit()


def delete_connection(connection_id: int, user_id: int) -> bool:
    with get_conn() as conn:
        cur = conn.execute(
            "DELETE FROM google_ads_connections WHERE id = ? AND user_id = ?",
            (connection_id, user_id),
        )
        conn.commit()
        return cur.rowcount > 0


def _row_to_dict(row) -> dict:
    cache = EMPTY_CACHE
    try:
        cache = json.loads(row["accounts_cache"] or "{}")
    except json.JSONDecodeError:
        pass
    return {
        "id": row["id"],
        "googleEmail": row["google_email"] or "",
        "googleSub": row["google_sub"] or "",
        "connectedAt": row["connected_at"],
        "mccs": cache.get("mccs") or [],
        "accountsByMcc": cache.get("accountsByMcc") or {},
    }
