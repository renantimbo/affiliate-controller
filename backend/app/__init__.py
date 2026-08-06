"""Fábrica da aplicação FastAPI do Affiliate Controller.

Monta o app a partir das peças do pacote (config, database, routers),
inicializa o banco no startup via lifespan e registra o CORS.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import config
from .database import init_db
from .routers import auth, google_ads, health, storage


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


def create_app() -> FastAPI:
    app = FastAPI(title=config.API_TITLE, version=config.API_VERSION, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.CORS_ORIGINS,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(storage.router)
    app.include_router(google_ads.router)
    return app
