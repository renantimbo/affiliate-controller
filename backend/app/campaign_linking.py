"""Vínculo automático campanha (local) ↔ conta/campanha Google Ads por nome."""


def _norm(name: str) -> str:
    return " ".join((name or "").strip().lower().split())


def _has_link(campaign: dict) -> bool:
    link = campaign.get("googleAdsLink") or {}
    return bool(link.get("connectionId") and link.get("customerId"))


def _find_matches(campaign_name: str, connection_id: int, cache: dict) -> list[dict]:
    target = _norm(campaign_name)
    if not target:
        return []

    matches = []
    for mcc_key, accounts in (cache.get("accountsByMcc") or {}).items():
        for acc in accounts:
            customer_id = str(acc.get("customerId") or "")
            mcc_id = str(acc.get("mccId") or (mcc_key if mcc_key != "_standalone" else customer_id))

            for camp in acc.get("campaigns") or []:
                if _norm(camp.get("name")) == target:
                    matches.append({
                        "connectionId": connection_id,
                        "mccId": mcc_id,
                        "customerId": customer_id,
                        "campaignId": str(camp.get("id") or ""),
                        "campaignName": camp.get("name") or "",
                        "matchedBy": "campaign",
                    })

            if _norm(acc.get("name")) == target:
                matches.append({
                    "connectionId": connection_id,
                    "mccId": mcc_id,
                    "customerId": customer_id,
                    "campaignId": "",
                    "campaignName": "",
                    "matchedBy": "account",
                })

    campaign_matches = [m for m in matches if m["matchedBy"] == "campaign"]
    pool = campaign_matches if campaign_matches else [m for m in matches if m["matchedBy"] == "account"]
    seen = set()
    unique = []
    for m in pool:
        key = (m["customerId"], m["mccId"], m.get("campaignId") or "")
        if key in seen:
            continue
        seen.add(key)
        unique.append(m)
    return unique


def auto_link_campaigns(campaigns: list[dict], connection_id: int, cache: dict) -> tuple[list[dict], list[dict]]:
    """Retorna (campanhas atualizadas, log de vínculos aplicados ou ignorados).

    Nos itens do log, `entityId`/`entityName` identificam a campanha local (o
    card do app); `campaignId`/`campaignName`/`mccId`/`customerId` identificam
    a campanha real do Google Ads a que ela foi vinculada — são conceitos
    diferentes, por isso não compartilham o prefixo "campaign".
    """
    if not campaigns:
        return [], []

    updated = []
    log = []

    for campaign in campaigns:
        c = dict(campaign)
        if _has_link(c):
            updated.append(c)
            continue

        name = c.get("name") or ""
        matches = _find_matches(name, connection_id, cache)
        if len(matches) == 1:
            m = matches[0]
            c["googleAdsLink"] = {
                "connectionId": m["connectionId"],
                "mccId": m["mccId"],
                "customerId": m["customerId"],
                "campaignId": m.get("campaignId") or "",
                "campaignName": m.get("campaignName") or "",
            }
            c["googleAdsCustomerId"] = m["customerId"]
            log.append({
                "entityId": c.get("id"),
                "entityName": name,
                "status": "linked",
                "matchedBy": m["matchedBy"],
                "campaignName": m.get("campaignName") or "",
                "customerId": m["customerId"],
            })
        elif len(matches) > 1:
            log.append({
                "entityId": c.get("id"),
                "entityName": name,
                "status": "ambiguous",
                "matchCount": len(matches),
            })
        updated.append(c)

    return updated, log
