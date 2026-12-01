"""Camada de acesso a dados do kv_store.

Funções puras de persistência, sem dependência do FastAPI — recebem/retornam
tipos simples e levantam erros de domínio que os routers traduzem em respostas
HTTP. Isso mantém as rotas finas e facilita testar a lógica isoladamente.
"""

import json
import zlib

from .database import get_conn


class InvalidJSONError(ValueError):
    """Levantada quando o valor a gravar não é uma string JSON válida."""


class VersionConflictError(Exception):
    """A gravação partiu de uma versão que não é mais a atual no servidor.

    Acontece quando outra aba/dispositivo salvou depois que este cliente leu os
    dados. Aceitar a gravação apagaria o que o outro salvou, então ela é recusada.
    """

    def __init__(self, current: dict | None):
        self.current = current
        super().__init__("os dados foram alterados em outro lugar")


# Versões anteriores de cada chave ficam em kv_store_history, compactadas (zlib),
# por HISTORY_DAYS dias. HISTORY_MAX_PER_KEY é só uma trava contra crescimento
# descontrolado (ex.: um bug gravando sem parar).
HISTORY_DAYS = 30
HISTORY_MAX_PER_KEY = 1000


def user_key(user_id: int, key: str) -> str:
    """Chave privada de um usuário no banco ("u{id}:{chave}")."""
    return f"u{int(user_id)}:{key}"


def compress_value(value: str) -> bytes:
    return zlib.compress(value.encode("utf-8"), 6)


def decompress_value(stored, compressed: int) -> str:
    if compressed:
        return zlib.decompress(stored).decode("utf-8")
    return stored if isinstance(stored, str) else stored.decode("utf-8")


def prune_history(conn) -> None:
    """Apaga versões com mais de HISTORY_DAYS dias e o excedente por chave."""
    conn.execute(
        "DELETE FROM kv_store_history WHERE replaced_at < datetime('now', ?)",
        (f"-{HISTORY_DAYS} days",),
    )
    conn.execute(
        """
        DELETE FROM kv_store_history WHERE id IN (
            SELECT id FROM (
                SELECT id, ROW_NUMBER() OVER (PARTITION BY key, shared ORDER BY id DESC) AS rn
                FROM kv_store_history
            ) WHERE rn > ?
        )
        """,
        (HISTORY_MAX_PER_KEY,),
    )


def _row_to_item(row) -> dict:
    return {
        "key": row["key"],
        "value": row["value"],
        "shared": bool(row["shared"]),
        "version": int(row["version"]),
        "updatedAt": row["updated_at"],
    }


def get_item(key: str, shared: bool) -> dict | None:
    """Retorna {key, value, shared, version, updatedAt} da chave, ou None se não existir."""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT key, value, shared, version, updated_at FROM kv_store WHERE key = ? AND shared = ?",
            (key, int(shared)),
        ).fetchone()
    return None if row is None else _row_to_item(row)


def set_item(
    key: str,
    value: str,
    shared: bool,
    base_version: int,
    user_id: int | None = None,
) -> dict:
    """Grava o valor da chave se `base_version` ainda for a versão atual.

    `base_version` é a versão que o cliente leu (0 = a chave ainda não existia).
    Se outro cliente gravou nesse meio-tempo, levanta VersionConflictError em vez
    de sobrescrever. O valor substituído é copiado para kv_store_history.
    Levanta InvalidJSONError se `value` não for JSON válido.
    """
    try:
        json.loads(value)
    except json.JSONDecodeError as exc:
        raise InvalidJSONError(str(exc)) from exc

    with get_conn() as conn:
        # BEGIN IMMEDIATE trava a escrita: ler a versão e gravar viram uma operação só.
        conn.execute("BEGIN IMMEDIATE")
        try:
            row = conn.execute(
                "SELECT key, value, shared, version, updated_at FROM kv_store WHERE key = ? AND shared = ?",
                (key, int(shared)),
            ).fetchone()
            current_version = int(row["version"]) if row else 0
            if base_version != current_version:
                raise VersionConflictError(_row_to_item(row) if row else None)

            if row is not None and row["value"] == value:
                conn.rollback()
                return _row_to_item(row)

            if row is not None:
                conn.execute(
                    """
                    INSERT INTO kv_store_history
                        (key, shared, version, value, compressed, updated_at, replaced_by)
                    VALUES (?, ?, ?, ?, 1, ?, ?)
                    """,
                    (key, int(shared), row["version"], compress_value(row["value"]),
                     row["updated_at"], user_id),
                )
                prune_history(conn)

            new_version = current_version + 1
            conn.execute(
                """
                INSERT INTO kv_store (key, shared, value, version, updated_at)
                VALUES (?, ?, ?, ?, datetime('now'))
                ON CONFLICT(key, shared) DO UPDATE SET
                    value = excluded.value,
                    version = excluded.version,
                    updated_at = excluded.updated_at
                """,
                (key, int(shared), value, new_version),
            )
            saved = conn.execute(
                "SELECT key, value, shared, version, updated_at FROM kv_store WHERE key = ? AND shared = ?",
                (key, int(shared)),
            ).fetchone()
            conn.commit()
        except BaseException:
            if conn.in_transaction:
                conn.rollback()
            raise
    return _row_to_item(saved)


def list_history(key: str, shared: bool, limit: int = 50) -> list[dict]:
    """Versões anteriores da chave (mais recente primeiro), sem o valor."""
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, version, updated_at, replaced_at, replaced_by, length(value) AS size
            FROM kv_store_history WHERE key = ? AND shared = ?
            ORDER BY id DESC LIMIT ?
            """,
            (key, int(shared), limit),
        ).fetchall()
    return [
        {
            "id": r["id"],
            "version": r["version"],
            "updatedAt": r["updated_at"],
            "replacedAt": r["replaced_at"],
            "replacedBy": r["replaced_by"],
            "size": r["size"],
        }
        for r in rows
    ]


def delete_item(key: str, shared: bool) -> bool:
    """Remove a chave e retorna se ela existia antes da remoção."""
    with get_conn() as conn:
        existed = conn.execute(
            "SELECT 1 FROM kv_store WHERE key = ? AND shared = ?", (key, int(shared))
        ).fetchone() is not None
        conn.execute(
            "DELETE FROM kv_store WHERE key = ? AND shared = ?", (key, int(shared))
        )
        conn.commit()
    return existed


def list_keys(prefix: str, shared: bool) -> list[str]:
    """Lista as chaves que começam com `prefix` no escopo (shared) informado."""
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT key FROM kv_store WHERE key LIKE ? AND shared = ?",
            (f"{prefix}%", int(shared)),
        ).fetchall()
    return [r["key"] for r in rows]


def get_history_value(history_id: int) -> dict | None:
    """Uma versão anterior completa (descompactada), para recuperar dados."""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT id, key, shared, version, value, compressed, updated_at, replaced_at "
            "FROM kv_store_history WHERE id = ?",
            (history_id,),
        ).fetchone()
    if row is None:
        return None
    return {
        "id": row["id"],
        "key": row["key"],
        "shared": bool(row["shared"]),
        "version": row["version"],
        "value": decompress_value(row["value"], row["compressed"]),
        "updatedAt": row["updated_at"],
        "replacedAt": row["replaced_at"],
    }
