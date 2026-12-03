"""Configurações do backend."""

import os
from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:
    load_dotenv = None

BACKEND_DIR = Path(__file__).resolve().parent.parent

if load_dotenv is not None:
    load_dotenv(BACKEND_DIR / ".env")

DB_PATH = BACKEND_DIR / "affiliate_controller.db"
API_TITLE = "Affiliate Controller API"
API_VERSION = "1.0.0"
# Origens autorizadas a chamar a API pelo navegador. Sobrescreva com
# CORS_ORIGINS (lista separada por vírgula) no .env, se necessário.
_DEFAULT_CORS_ORIGINS = (
    "https://ads.criazero.com.br",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)
CORS_ORIGINS = [
    o.strip()
    for o in os.getenv("CORS_ORIGINS", ",".join(_DEFAULT_CORS_ORIGINS)).split(",")
    if o.strip()
]
_frontend = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
if _frontend and _frontend not in CORS_ORIGINS:
    CORS_ORIGINS.append(_frontend)

GOOGLE_ADS_APP_KEYS = ("developer_token", "client_id", "client_secret")
GOOGLE_ADS_USER_ENV_KEY = "refresh_token"
GOOGLE_ADS_KEYS = GOOGLE_ADS_APP_KEYS + (GOOGLE_ADS_USER_ENV_KEY,)


def google_ads_settings() -> dict:
    return {
        "developer_token": os.getenv("GOOGLE_ADS_DEVELOPER_TOKEN", "").strip(),
        "client_id": os.getenv("GOOGLE_ADS_CLIENT_ID", "").strip(),
        "client_secret": os.getenv("GOOGLE_ADS_CLIENT_SECRET", "").strip(),
        "refresh_token": os.getenv("GOOGLE_ADS_REFRESH_TOKEN", "").strip(),
        "login_customer_id": os.getenv("GOOGLE_ADS_LOGIN_CUSTOMER_ID", "").strip(),
    }


def auth_oauth_redirect_uri() -> str:
    return os.getenv(
        "AUTH_OAUTH_REDIRECT_URI",
        os.getenv(
            "GOOGLE_ADS_OAUTH_REDIRECT_URI",
            "http://127.0.0.1:8000/api/auth/google/callback",
        ),
    ).strip()


def frontend_url() -> str:
    return os.getenv("FRONTEND_URL", "http://localhost:5173").strip()


def google_ads_oauth_redirect_uri() -> str:
    return auth_oauth_redirect_uri()
