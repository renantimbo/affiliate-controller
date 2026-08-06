"""Usuários e sessões do app."""

import secrets
from datetime import datetime, timedelta, timezone

from .database import get_conn

SESSION_TTL_DAYS = 30


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _session_expires() -> str:
    return (datetime.now(timezone.utc) + timedelta(days=SESSION_TTL_DAYS)).replace(microsecond=0).isoformat()


def upsert_user(google_sub: str, email: str, name: str = "", picture: str = "") -> dict:
    now = _now_iso()
    with get_conn() as conn:
        row = conn.execute("SELECT id FROM users WHERE google_sub = ?", (google_sub,)).fetchone()
        if row:
            user_id = row["id"]
            conn.execute(
                "UPDATE users SET email = ?, name = ?, picture = ?, updated_at = ? WHERE id = ?",
                (email, name, picture, now, user_id),
            )
        else:
            cur = conn.execute(
                "INSERT INTO users (google_sub, email, name, picture, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (google_sub, email, name, picture, now, now),
            )
            user_id = cur.lastrowid
        conn.commit()
    return get_user(user_id)


def get_user(user_id: int) -> dict | None:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id, google_sub, email, name, picture, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "googleSub": row["google_sub"],
        "email": row["email"],
        "name": row["name"] or "",
        "picture": row["picture"] or "",
        "createdAt": row["created_at"],
    }


def create_session(user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)",
            (token, user_id, _session_expires()),
        )
        conn.commit()
    return token


def get_user_by_session(token: str) -> dict | None:
    if not token:
        return None
    with get_conn() as conn:
        row = conn.execute(
            "SELECT user_id, expires_at FROM sessions WHERE token = ?",
            (token,),
        ).fetchone()
        if not row:
            return None
        if row["expires_at"] < _now_iso():
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
            conn.commit()
            return None
        return get_user(row["user_id"])


def delete_session(token: str) -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
        conn.commit()
