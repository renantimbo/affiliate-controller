"""Rotas do store de chave/valor (/api/storage).

Imita a interface get/set/delete/list do storage de artifacts do claude.ai,
persistindo em SQLite local. Delega a persistência ao repository e apenas
traduz resultados/erros em respostas HTTP.
"""

from fastapi import APIRouter, HTTPException

from .. import repository
from ..schemas import DeleteResult, KeyList, SetPayload, StorageItem

router = APIRouter(prefix="/api/storage", tags=["storage"])


@router.get("/{key}", response_model=StorageItem)
def get_value(key: str, shared: bool = False):
    item = repository.get_item(key, shared)
    if item is None:
        raise HTTPException(status_code=404, detail="chave não encontrada")
    return item


@router.put("/{key}", response_model=StorageItem)
def set_value(key: str, payload: SetPayload):
    try:
        return repository.set_item(key, payload.value, payload.shared)
    except repository.InvalidJSONError as exc:
        raise HTTPException(
            status_code=400, detail=f"value precisa ser uma string JSON válida: {exc}"
        )


@router.delete("/{key}", response_model=DeleteResult)
def delete_value(key: str, shared: bool = False):
    existed = repository.delete_item(key, shared)
    return {"key": key, "deleted": existed, "shared": shared}


@router.get("", response_model=KeyList)
def list_keys(prefix: str = "", shared: bool = False):
    return {"keys": repository.list_keys(prefix, shared), "prefix": prefix, "shared": shared}
