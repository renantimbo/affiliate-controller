"""Rotas Google Ads (importação por conexão/MCC/conta)."""

import logging
from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from .. import connections_repo, google_ads, campaign_linking
from ..auth_deps import get_current_user
from ..schemas import SyncPayload

router = APIRouter(prefix="/api/google-ads", tags=["google-ads"])
logger = logging.getLogger(__name__)

_GOOGLE_AUTH_ERRORS = (
    "invalid_grant",
    "invalid_client",
    "unauthorized_client",
    "token has been expired",
    "token has been revoked",
)


def _is_google_auth_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    if any(marker in msg for marker in _GOOGLE_AUTH_ERRORS):
        return True
    return type(exc).__name__ in {"RefreshError", "GoogleAuthError"}


def _handle(callable_):
    try:
        return callable_()
    except google_ads.GoogleAdsNotConfigured as exc:
        raise HTTPException(status_code=400, detail=f"Google Ads não configurado ({exc}).")
    except google_ads.GoogleAdsNotInstalled:
        raise HTTPException(status_code=501, detail="Biblioteca google-ads não instalada.")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.warning("Google Ads API error: %s", exc)
        if _is_google_auth_error(exc):
            raise HTTPException(
                status_code=403,
                detail=(
                    "Conexão Google Ads expirada ou revogada. "
                    "Vá em Contas, remova a conta e conecte novamente via Google."
                ),
            )
        raise HTTPException(status_code=502, detail=f"Erro ao falar com a API do Google Ads: {exc}")


@router.get("/connections")
def list_connections(user: dict = Depends(get_current_user)):
    return {"connections": connections_repo.list_connections(user["id"])}


@router.post("/connections/{connection_id}/sync")
def sync_connection(
    connection_id: int,
    payload: SyncPayload = SyncPayload(),
    user: dict = Depends(get_current_user),
):
    token = _handle(lambda: connections_repo.get_refresh_token(connection_id, user["id"]))
    cache = _handle(lambda: google_ads.discover_accounts(token))
    connections_repo.save_accounts_cache(connection_id, user["id"], cache)

    updated_campaigns = payload.campaigns
    auto_links = []
    if payload.campaigns:
        updated_campaigns, auto_links = campaign_linking.auto_link_campaigns(
            payload.campaigns, connection_id, cache
        )

    return {
        "connection": connections_repo.get_connection(connection_id, user["id"]),
        "campaigns": updated_campaigns,
        "autoLinks": auto_links,
    }


@router.get("/metrics")
def metrics(
    connection_id: int,
    mcc_id: str,
    customer_id: str,
    days: int = 30,
    start_date: str = "",
    end_date: str = "",
    campaign_id: str = "",
    campaign_name: str = "",
    user: dict = Depends(get_current_user),
):
    token = _handle(lambda: connections_repo.get_refresh_token(connection_id, user["id"]))
    cid = campaign_id.strip() or None
    cname = campaign_name.strip() or None
    sd = start_date.strip()
    ed = end_date.strip()
    if sd or ed:
        if not sd or not ed:
            raise HTTPException(status_code=400, detail="Informe data inicial e data final.")
        try:
            start = date.fromisoformat(sd)
            end = date.fromisoformat(ed)
        except ValueError:
            raise HTTPException(status_code=400, detail="Datas inválidas. Use o formato AAAA-MM-DD.")
        result = _handle(
            lambda: google_ads.fetch_daily_metrics(
                token, mcc_id, customer_id,
                campaign_id=cid, campaign_name=cname,
                start_date=start, end_date=end,
            )
        )
        return {
            "connectionId": connection_id,
            "mccId": mcc_id,
            "customerId": customer_id,
            "startDate": sd,
            "endDate": ed,
            "currency": result["currency"],
            "rows": result["rows"],
        }

    days = max(1, min(int(days), 365))
    result = _handle(
        lambda: google_ads.fetch_daily_metrics(
            token, mcc_id, customer_id, days, campaign_id=cid, campaign_name=cname
        )
    )
    return {
        "connectionId": connection_id,
        "mccId": mcc_id,
        "customerId": customer_id,
        "days": days,
        "currency": result["currency"],
        "rows": result["rows"],
    }
