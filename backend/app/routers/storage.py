"""Rotas do store de chave/valor (/api/storage).

Imita a interface get/set/delete/list do storage de artifacts do claude.ai,
persistindo em SQLite local. Delega a persistência ao repository e apenas
traduz resultados/erros em respostas HTTP. Todas as rotas exigem login.

Gravações usam controle de versão otimista: o cliente manda a versão que leu
(`baseVersion`) e, se outro cliente já gravou depois disso, a resposta é 409
com o valor atual — nunca uma sobrescrita silenciosa.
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


@router.get("", response_model=KeyList)
def list_keys(prefix: str = "", shared: bool = False):
    return {"keys": repository.list_keys(prefix, shared), "prefix": prefix, "shared": shared}


@router.get("/{key}/history", response_model=list[HistoryEntry])
def get_history(key: str, shared: bool = False, limit: int = 50):
    return repository.list_history(key, shared, max(1, min(limit, 200)))


@router.get("/{key}", response_model=StorageItem)
def get_value(key: str, shared: bool = False):
    item = repository.get_item(key, shared)
    if item is None:
        raise HTTPException(status_code=404, detail="chave não encontrada")
    return item


@router.put("/{key}", response_model=StorageItem)
def set_value(key: str, payload: SetPayload, user: dict = Depends(get_current_user)):
    try:
        return repository.set_item(
            key, payload.value, payload.shared, payload.baseVersion, user_id=user["id"]
        )
    except repository.InvalidJSONError as exc:
        raise HTTPException(
            status_code=400, detail=f"value precisa ser uma string JSON válida: {exc}"
        )
    except repository.VersionConflictError as exc:
        return JSONResponse(
            status_code=409,
            content={
                "detail": "Os dados foram alterados em outra aba ou dispositivo.",
                "current": exc.current,
            },
        )


@router.delete("/{key}", response_model=DeleteResult)
def delete_value(key: str, shared: bool = False):
    existed = repository.delete_item(key, shared)
    return {"key": key, "deleted": existed, "shared": shared}
