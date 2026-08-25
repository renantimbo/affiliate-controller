"""Autenticação do app via Google OAuth."""

import re

import requests
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse, Response

from .. import auth_repo, connections_repo, oauth_flow
from ..auth_deps import get_current_user

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _normalize_picture(url: str) -> str:
    url = (url or "").strip()
    if not url.startswith("http"):
        return ""
    if "googleusercontent.com" in url and not re.search(r"=s\d", url):
        url = f"{url}=s96-c"
    return url


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    return {"user": user, "connections": connections_repo.list_connections(user["id"])}


@router.get("/avatar")
def avatar(user: dict = Depends(get_current_user)):
    url = _normalize_picture(user.get("picture") or "")
    if not url:
        raise HTTPException(status_code=404, detail="Avatar não disponível.")
    try:
        res = requests.get(
            url,
            timeout=10,
            headers={"User-Agent": "AffiliateController/1.0"},
        )
        res.raise_for_status()
    except Exception:
        raise HTTPException(status_code=404, detail="Não foi possível carregar o avatar.")
    content_type = (res.headers.get("content-type") or "image/jpeg").split(";")[0]
    return Response(
        content=res.content,
        media_type=content_type,
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.get("/google/start/login")
def google_start_login():
    try:
        url = oauth_flow.create_authorization_url(mode="login")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return RedirectResponse(url)


@router.get("/google/link-url")
def google_link_url(user: dict = Depends(get_current_user)):
    try:
        url = oauth_flow.create_authorization_url(mode="link", user_id=user["id"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"url": url}


@router.get("/google/callback")
def google_callback(code: str = "", state: str = "", error: str = ""):
    if error:
        return RedirectResponse(oauth_flow.frontend_error_url(error))
    if not code or not state:
        return RedirectResponse(oauth_flow.frontend_error_url("Resposta OAuth incompleta."))
    try:
        url = oauth_flow.handle_callback(code, state)
    except Exception as exc:
        import traceback
        traceback.print_exc()
        return RedirectResponse(oauth_flow.frontend_error_url(str(exc)))
    return RedirectResponse(url)


@router.post("/logout")
def logout(request: Request, user: dict = Depends(get_current_user)):
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        auth_repo.delete_session(auth.split(" ", 1)[1].strip())
    return {"ok": True}


@router.delete("/connections/{connection_id}")
def delete_connection(connection_id: int, user: dict = Depends(get_current_user)):
    if not connections_repo.delete_connection(connection_id, user["id"]):
        raise HTTPException(status_code=404, detail="Conexão não encontrada.")
    return {"ok": True}
