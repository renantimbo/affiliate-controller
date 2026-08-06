"""Camada de acesso a dados do kv_store.

Funções puras de persistência, sem dependência do FastAPI — recebem/retornam
tipos simples e levantam erros de domínio que os routers traduzem em respostas
HTTP. Isso mantém as rotas finas e facilita testar a lógica isoladamente.
"""

import json

from .database import get_conn


class InvalidJSONError(ValueError):
    """Levantada quando o valor a gravar não é uma string JSON válida."""


def get_item(key: str, shared: bool) -> dict | None:
    """Retorna {key, value, shared} para a chave, ou None se não existir."""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT key, value, shared FROM kv_store WHERE key = ? AND shared = ?",
            (key, int(shared)),
        ).fetchone()
    if row is None:
        return None
    return {"key": row["key"], "value": row["value"], "shared": bool(row["shared"])}


def set_item(key: str, value: str, shared: bool) -> dict:
    """Grava (ou atualiza) o valor da chave.

    Valida que `value` é JSON válido — é isso que torna o store um "banco de
    dados em JSON" e não um texto qualquer. Levanta InvalidJSONError caso não seja.
    """
    try:
        json.loads(value)
    except json.JSONDecodeError as exc:
        raise InvalidJSONError(str(exc)) from exc

    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO kv_store (key, shared, value, updated_at)
            VALUES (?, ?, ?, datetime('now'))
            ON CONFLICT(key, shared) DO UPDATE SET
                value = excluded.value,
                updated_at = excluded.updated_at
            """,
            (key, int(shared), value),
        )
        conn.commit()
    return {"key": key, "value": value, "shared": shared}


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
