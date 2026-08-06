"""Criptografia simétrica para tokens OAuth armazenados no banco."""

import base64
import hashlib
import os

from cryptography.fernet import Fernet, InvalidToken

from .config import google_ads_settings


def _fernet() -> Fernet:
    key = os.getenv("ENCRYPTION_KEY", "").strip()
    if not key:
        # Fallback local: chave determinística a partir do client_secret (single-user).
        secret = google_ads_settings()["client_secret"]
        if not secret:
            raise ValueError("Defina ENCRYPTION_KEY ou GOOGLE_ADS_CLIENT_SECRET no .env")
        digest = hashlib.sha256(secret.encode()).digest()
        key = base64.urlsafe_b64encode(digest).decode()
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise ValueError("Não foi possível descriptografar o token OAuth (ENCRYPTION_KEY alterada?)") from exc
