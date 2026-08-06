"""Rota de health check."""

from fastapi import APIRouter

from ..schemas import Health

router = APIRouter(tags=["health"])


@router.get("/api/health", response_model=Health)
def health():
    return {"status": "ok"}
