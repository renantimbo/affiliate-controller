"""Modelos de entrada e saída da API (pydantic)."""

from pydantic import BaseModel


class SetPayload(BaseModel):
    value: str
    shared: bool = False
    # Versão que o cliente leu (0 = chave nova). Obrigatória: sem ela uma aba
    # desatualizada poderia sobrescrever o que outra salvou depois.
    baseVersion: int


class StorageItem(BaseModel):
    key: str
    value: str
    shared: bool
    version: int
    updatedAt: str | None = None


class HistoryEntry(BaseModel):
    id: int
    version: int
    updatedAt: str | None = None
    replacedAt: str | None = None
    replacedBy: int | None = None
    size: int


class DeleteResult(BaseModel):
    key: str
    deleted: bool
    shared: bool


class KeyList(BaseModel):
    keys: list[str]
    prefix: str
    shared: bool


class Health(BaseModel):
    status: str


class SyncPayload(BaseModel):
    campaigns: list[dict] = []
