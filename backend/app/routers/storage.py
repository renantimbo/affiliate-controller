"""Rotas do store de chave/valor (/api/storage).

Imita a interface get/set/delete/list do storage de artifacts do claude.ai,
persistindo em SQLite local. Delega a persistência ao repository e apenas
traduz resultados/erros em respostas HTTP. Todas as rotas exigem login.

Gravações usam controle de versão otimista: o cliente manda a versão que leu
(`baseVersion`) e, se outro cliente já gravou depois disso, a resposta é 409
com o valor atual — nunca uma sobrescrita silenciosa.

Chaves privadas (shared=false) são separadas por usuário: no banco ficam como
"u{id}:{chave}", então cada login só lê e grava os próprios dados. O cliente
continua usando a chave sem prefixo.
"""

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse

from .. import repository
from ..auth_deps import get_current_user
from ..schemas import DeleteResult, HistoryEntry, KeyList, SetPayload, StorageItem

router = APIRouter(
    prefix="/api/storage",
    tags=["storage"],
    dependencies=[Depends(get_current_user)],
)


def _scoped(key: str, shared: bool, user: dict) -> str:
    return key if shared else repository.user_key(user["id"], key)


def _unscoped(item: dict | None, key: str) -> dict | None:
    """Devolve o item com a chave como o cliente pediu (sem o prefixo do usuário)."""
    if item is not None:
        item = {**item, "key": key}
    return item


@router.get("", response_model=KeyList)
def list_keys(prefix: str = "", shared: bool = False, user: dict = Depends(get_current_user)):
    scope = "" if shared else repository.user_key(user["id"], "")
    keys = [k[len(scope):] for k in repository.list_keys(scope + prefix, shared)]
    return {"keys": keys, "prefix": prefix, "shared": shared}


@router.get("/{key}/history", response_model=list[HistoryEntry])
def get_history(key: str, shared: bool = False, limit: int = 50, user: dict = Depends(get_current_user)):
    rows = repository.list_history(_scoped(key, shared, user), shared, max(1, min(limit, 200)))
    return [{**r, "key": key} if "key" in r else r for r in rows]


@router.get("/{key}", response_model=StorageItem)
def get_value(key: str, shared: bool = False, user: dict = Depends(get_current_user)):
    item = repository.get_item(_scoped(key, shared, user), shared)
    if item is None:
        raise HTTPException(status_code=404, detail="chave não encontrada")
    return _unscoped(item, key)


@router.put("/{key}", response_model=StorageItem)
def set_value(key: str, payload: SetPayload, user: dict = Depends(get_current_user)):
    try:
        item = repository.set_item(
            _scoped(key, payload.shared, user), payload.value, payload.shared,
            payload.baseVersion, user_id=user["id"],
        )
        return _unscoped(item, key)
    except repository.InvalidJSONError as exc:
        raise HTTPException(
            status_code=400, detail=f"value precisa ser uma string JSON válida: {exc}"
        )
    except repository.VersionConflictError as exc:
        return JSONResponse(
            status_code=409,
            content={
                "detail": "Os dados foram alterados em outra aba ou dispositivo.",
                "current": _unscoped(exc.current, key),
            },
        )


@router.delete("/{key}", response_model=DeleteResult)
def delete_value(key: str, shared: bool = False, user: dict = Depends(get_current_user)):
    existed = repository.delete_item(_scoped(key, shared, user), shared)
    return {"key": key, "deleted": existed, "shared": shared}
