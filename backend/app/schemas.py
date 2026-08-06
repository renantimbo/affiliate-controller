"""Modelos de entrada e saída da API (pydantic)."""

from pydantic import BaseModel


class SetPayload(BaseModel):
    value: str
    shared: bool = False


class StorageItem(BaseModel):
    key: str
    value: str
    shared: bool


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
