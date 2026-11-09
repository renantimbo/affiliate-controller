"""Conexão e inicialização do SQLite."""

import sqlite3
import zlib
from contextlib import contextmanager

from .config import DB_PATH


@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def _table_cols(conn, table: str) -> set[str]:
    return {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}


def init_db():
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS kv_store (
                key TEXT NOT NULL,
                shared INTEGER NOT NULL DEFAULT 0,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                PRIMARY KEY (key, shared)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                google_sub TEXT NOT NULL UNIQUE,
                email TEXT NOT NULL DEFAULT '',
                name TEXT NOT NULL DEFAULT '',
                picture TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS google_ads_connections (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                google_sub TEXT NOT NULL,
                google_email TEXT NOT NULL DEFAULT '',
                refresh_token TEXT NOT NULL,
                accounts_cache TEXT NOT NULL DEFAULT '{}',
                connected_at TEXT NOT NULL,
                UNIQUE(user_id, google_sub),
                FOREIGN KEY (user_id) REFERENCES users(id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS oauth_states (
                state TEXT PRIMARY KEY,
                expires_at TEXT NOT NULL,
                code_verifier TEXT NOT NULL DEFAULT '',
                mode TEXT NOT NULL DEFAULT 'login',
                user_id INTEGER
            )
            """
        )

        ga_cols = _table_cols(conn, "google_ads_connections")
        if ga_cols and "user_id" not in ga_cols:
            conn.execute("DROP TABLE google_ads_connections")
            conn.execute(
                """
                CREATE TABLE google_ads_connections (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    google_sub TEXT NOT NULL,
                    google_email TEXT NOT NULL DEFAULT '',
                    refresh_token TEXT NOT NULL,
                    accounts_cache TEXT NOT NULL DEFAULT '{}',
                    connected_at TEXT NOT NULL,
                    UNIQUE(user_id, google_sub),
                    FOREIGN KEY (user_id) REFERENCES users(id)
                )
                """
            )

        kv_cols = _table_cols(conn, "kv_store")
        if "version" not in kv_cols:
            conn.execute("ALTER TABLE kv_store ADD COLUMN version INTEGER NOT NULL DEFAULT 1")

        # Cópias das versões anteriores de cada chave: toda gravação guarda aqui o
        # valor que está sendo substituído, para dar pra recuperar dados sobrescritos.
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS kv_store_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                key TEXT NOT NULL,
                shared INTEGER NOT NULL,
                version INTEGER NOT NULL,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                replaced_at TEXT NOT NULL DEFAULT (datetime('now')),
                replaced_by INTEGER
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_kv_history_key ON kv_store_history (key, shared, id)"
        )
        compacted = False
        if "compressed" not in _table_cols(conn, "kv_store_history"):
            conn.execute(
                "ALTER TABLE kv_store_history ADD COLUMN compressed INTEGER NOT NULL DEFAULT 0"
            )
        # Versões gravadas antes da compactação existir: compacta uma vez.
        pending = conn.execute(
            "SELECT id, value FROM kv_store_history WHERE compressed = 0"
        ).fetchall()
        for row in pending:
            conn.execute(
                "UPDATE kv_store_history SET value = ?, compressed = 1 WHERE id = ?",
                (zlib.compress(row["value"].encode("utf-8"), 6), row["id"]),
            )
            compacted = True

        oauth_cols = _table_cols(conn, "oauth_states")
        if "code_verifier" not in oauth_cols:
            conn.execute("ALTER TABLE oauth_states ADD COLUMN code_verifier TEXT NOT NULL DEFAULT ''")
        if "mode" not in oauth_cols:
            conn.execute("ALTER TABLE oauth_states ADD COLUMN mode TEXT NOT NULL DEFAULT 'login'")
        if "user_id" not in oauth_cols:
            conn.execute("ALTER TABLE oauth_states ADD COLUMN user_id INTEGER")

        conn.commit()

        # Depois de compactar as versões antigas, o arquivo só encolhe com VACUUM
        # (roda uma vez só, na subida em que a compactação acontece).
        if compacted:
            conn.execute("VACUUM")
