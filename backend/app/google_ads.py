"""Integração com a API do Google Ads (por conexão OAuth do usuário)."""

from datetime import date, timedelta

from .config import GOOGLE_ADS_APP_KEYS, google_ads_settings


class GoogleAdsNotConfigured(Exception):
    def __init__(self, missing):
        self.missing = missing
        super().__init__(f"credenciais ausentes: {', '.join(missing)}")


class GoogleAdsNotInstalled(Exception):
    """Biblioteca google-ads não instalada."""


def missing_app_credentials() -> list[str]:
    s = google_ads_settings()
    return [k for k in GOOGLE_ADS_APP_KEYS if not s.get(k)]


def _digits(value) -> str:
    return "".join(ch for ch in str(value) if ch.isdigit())


def _norm(name: str) -> str:
    return " ".join((name or "").strip().lower().split())


IGNORED_CAMPAIGN_NAMES = {"aquecimento"}


def _is_ignored_campaign(name: str) -> bool:
    return _norm(name) in IGNORED_CAMPAIGN_NAMES


def _resolve_campaign_id(
    refresh_token: str,
    mcc_id: str,
    customer_id: str,
    campaign_id: str | None = None,
    campaign_name: str | None = None,
) -> str | None:
    """Resolve campanha por ID ou nome (match exato, case-insensitive)."""
    if campaign_id:
        return _digits(campaign_id)
    target = _norm(campaign_name or "")
    if not target:
        return None
    try:
        client = _build_client(refresh_token, login_customer_id=mcc_id or customer_id)
        service = client.get_service("GoogleAdsService")
        cid = _digits(customer_id)
        query = """
            SELECT campaign.id, campaign.name
            FROM campaign
            WHERE campaign.status != 'REMOVED'
        """
        for batch in service.search_stream(customer_id=cid, query=query):
            for row in batch.results:
                if _norm(row.campaign.name) == target:
                    return _digits(row.campaign.id)
    except Exception:
        return None
    return None


def _build_client(refresh_token: str, login_customer_id: str | None = None):
    missing = missing_app_credentials()
    if missing:
        raise GoogleAdsNotConfigured(missing)
    if not refresh_token:
        raise GoogleAdsNotConfigured(["refresh_token"])

    try:
        from google.ads.googleads.client import GoogleAdsClient
    except ImportError as exc:
        raise GoogleAdsNotInstalled() from exc

    s = google_ads_settings()
    config = {
        "developer_token": s["developer_token"],
        "client_id": s["client_id"],
        "client_secret": s["client_secret"],
        "refresh_token": refresh_token,
        "use_proto_plus": True,
    }
    if login_customer_id:
        config["login_customer_id"] = _digits(login_customer_id)
    return GoogleAdsClient.load_from_dict(config)


def discover_accounts(refresh_token: str) -> dict:
    client = _build_client(refresh_token)
    customer_service = client.get_service("CustomerService")
    accessible = customer_service.list_accessible_customers()
    ids = [_digits(rn.split("/")[-1]) for rn in accessible.resource_names]

    mccs = []
    accounts_by_mcc: dict[str, list] = {}
    standalone_key = "_standalone"

    for cid in ids:
        info = _customer_info(refresh_token, cid)
        if not info:
            continue
        if info["manager"]:
            mccs.append({"mccId": cid, "name": info["name"], "currency": info["currency"]})
            accounts_by_mcc[cid] = list_client_accounts(refresh_token, cid)
        else:
            accounts_by_mcc.setdefault(standalone_key, []).append({
                "customerId": cid,
                "name": info["name"],
                "currency": info["currency"],
                "timeZone": info.get("timeZone", ""),
                "status": info.get("status", ""),
                "mccId": cid,
            })

    covered_by_mcc = {
        acc["customerId"]
        for key, accts in accounts_by_mcc.items()
        if key != standalone_key
        for acc in accts
    }
    if standalone_key in accounts_by_mcc:
        accounts_by_mcc[standalone_key] = [
            a for a in accounts_by_mcc[standalone_key] if a["customerId"] not in covered_by_mcc
        ]
        if not accounts_by_mcc[standalone_key]:
            del accounts_by_mcc[standalone_key]

    mccs.sort(key=lambda x: (x["name"] or "").lower())
    for key in accounts_by_mcc:
        accounts_by_mcc[key].sort(key=lambda x: (x["name"] or "").lower())
        for acc in accounts_by_mcc[key]:
            mcc = acc.get("mccId") or (key if key != standalone_key else acc["customerId"])
            acc["campaigns"] = list_campaigns(refresh_token, mcc, acc["customerId"])
    return {"mccs": mccs, "accountsByMcc": accounts_by_mcc}


def list_campaigns(refresh_token: str, mcc_id: str, customer_id: str) -> list[dict]:
    """Todas as campanhas de uma conta, inclusive pausadas e removidas.

    Removidas entram de propósito: o app guarda o histórico de todas as campanhas
    de todo o tempo, e uma campanha removida no Google Ads continua tendo custo e
    faturamento que fazem parte do resultado.
    """
    try:
        client = _build_client(refresh_token, login_customer_id=mcc_id or customer_id)
        service = client.get_service("GoogleAdsService")
        query = """
            SELECT campaign.id, campaign.name, campaign.status, campaign.start_date_time
            FROM campaign
        """
        campaigns = []
        for batch in service.search_stream(customer_id=_digits(customer_id), query=query):
            for row in batch.results:
                c = row.campaign
                if _is_ignored_campaign(c.name):
                    continue
                campaigns.append({
                    "id": str(c.id),
                    "name": c.name,
                    "status": c.status.name,
                    # "campaign.start_date" foi renomeado pra "start_date_time" na API atual;
                    # vem como "yyyy-MM-dd HH:mm:ss" no fuso do cliente — usamos só a data.
                    "startDate": (c.start_date_time or "")[:10],
                })
        campaigns.sort(key=lambda x: (x["name"] or "").lower())
        return campaigns
    except Exception:
        return []


def _customer_info(refresh_token: str, customer_id: str) -> dict | None:
    try:
        client = _build_client(refresh_token, login_customer_id=customer_id)
        service = client.get_service("GoogleAdsService")
        query = """
            SELECT
              customer.id,
              customer.descriptive_name,
              customer.manager,
              customer.currency_code,
              customer.time_zone,
              customer.status
            FROM customer
            LIMIT 1
        """
        for batch in service.search_stream(customer_id=_digits(customer_id), query=query):
            for row in batch.results:
                c = row.customer
                return {
                    "customerId": str(c.id),
                    "name": c.descriptive_name,
                    "manager": bool(c.manager),
                    "currency": c.currency_code,
                    "timeZone": c.time_zone,
                    "status": c.status.name,
                }
    except Exception:
        return None
    return None


def list_client_accounts(refresh_token: str, mcc_id: str) -> list[dict]:
    client = _build_client(refresh_token, login_customer_id=mcc_id)
    service = client.get_service("GoogleAdsService")
    query = """
        SELECT
          customer_client.id,
          customer_client.descriptive_name,
          customer_client.currency_code,
          customer_client.time_zone,
          customer_client.status
        FROM customer_client
        WHERE customer_client.manager = FALSE
    """
    accounts = []
    for batch in service.search_stream(customer_id=_digits(mcc_id), query=query):
        for row in batch.results:
            c = row.customer_client
            accounts.append({
                "customerId": str(c.id),
                "name": c.descriptive_name,
                "currency": c.currency_code,
                "timeZone": c.time_zone,
                "status": c.status.name,
                "mccId": _digits(mcc_id),
            })
    return accounts


def _campaign_settings(
    refresh_token: str,
    mcc_id: str,
    customer_id: str,
    campaign_id: str | None = None,
    campaign_name: str | None = None,
) -> dict:
    """CPA desejado e orçamento diário da campanha vinculada."""
    resolved_id = _resolve_campaign_id(
        refresh_token, mcc_id, customer_id, campaign_id, campaign_name
    )
    try:
        client = _build_client(refresh_token, login_customer_id=mcc_id or customer_id)
        service = client.get_service("GoogleAdsService")
        cid = _digits(customer_id)
        # Com o ID em mãos, a campanha é buscada mesmo se removida (o histórico dela
        # também é guardado); sem ID, as removidas ficam de fora da busca por nome.
        where = f"campaign.id = {resolved_id}" if resolved_id else "campaign.status != 'REMOVED'"
        query = f"""
            SELECT
              campaign.id,
              campaign.name,
              campaign.campaign_budget,
              campaign.target_cpa.target_cpa_micros,
              campaign.maximize_conversions.target_cpa_micros,
              campaign_budget.amount_micros,
              campaign_budget.total_amount_micros
            FROM campaign
            WHERE {where}
        """
        cpa_values = []
        budget_micros = 0
        budgets_seen: set[str] = set()
        for batch in service.search_stream(customer_id=cid, query=query):
            for row in batch.results:
                if resolved_id and _digits(row.campaign.id) != resolved_id:
                    continue
                if not resolved_id and campaign_name:
                    if _norm(row.campaign.name) != _norm(campaign_name):
                        continue
                for micros in (
                    row.campaign.target_cpa.target_cpa_micros,
                    row.campaign.maximize_conversions.target_cpa_micros,
                ):
                    if micros and int(micros) > 0:
                        cpa_values.append(int(micros))
                budget_key = row.campaign.campaign_budget or str(row.campaign.id)
                if budget_key in budgets_seen:
                    continue
                amount = int(row.campaign_budget.amount_micros or 0)
                if amount <= 0:
                    amount = int(row.campaign_budget.total_amount_micros or 0)
                if amount <= 0:
                    continue
                budgets_seen.add(budget_key)
                budget_micros = amount
                if resolved_id or campaign_name:
                    break
            if budget_micros > 0 and (resolved_id or campaign_name):
                break
        target_cpa = sum(cpa_values) // len(cpa_values) if cpa_values else 0
        return {"target_cpa_micros": target_cpa, "budget_micros": budget_micros}
    except Exception:
        return {"target_cpa_micros": 0, "budget_micros": 0}


def fetch_daily_metrics(
    refresh_token: str,
    mcc_id: str,
    customer_id: str,
    days: int = 30,
    campaign_id: str | None = None,
    campaign_name: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict:
    client = _build_client(refresh_token, login_customer_id=mcc_id or customer_id)
    service = client.get_service("GoogleAdsService")
    cid = _digits(customer_id)
    if start_date and end_date:
        if start_date > end_date:
            raise ValueError("Data inicial não pode ser posterior à data final.")
        if (end_date - start_date).days > 364:
            raise ValueError("Período máximo de 365 dias.")
        start = start_date
        end = end_date
    else:
        end = date.today()
        start = end - timedelta(days=max(1, days) - 1)
    resolved_id = _resolve_campaign_id(
        refresh_token, mcc_id, customer_id, campaign_id, campaign_name
    )
    campaign_filter = ""
    if resolved_id:
        campaign_filter = f" AND campaign.id = {resolved_id}"
    settings = _campaign_settings(
        refresh_token, mcc_id, customer_id, campaign_id, campaign_name
    )
    fallback_budget = round(settings["budget_micros"] / 1_000_000, 4)
    fallback_tcpa_micros = settings["target_cpa_micros"]
    query = f"""
        SELECT
          segments.date,
          customer.currency_code,
          metrics.impressions,
          metrics.clicks,
          metrics.cost_micros,
          metrics.conversions,
          metrics.conversions_value,
          metrics.average_target_cpa_micros
        FROM campaign
        WHERE segments.date BETWEEN '{start.isoformat()}' AND '{end.isoformat()}'
        {campaign_filter}
    """

    agg = {}
    currency = None
    for batch in service.search_stream(customer_id=cid, query=query):
        for row in batch.results:
            if currency is None:
                currency = row.customer.currency_code
            d = str(row.segments.date)
            day = agg.setdefault(d, {
                "impressions": 0,
                "clicks": 0,
                "cost_micros": 0,
                "conversions": 0.0,
                "convValue": 0.0,
                "target_cpa_weighted": 0,
                "target_cpa_weight": 0,
            })
            day["impressions"] += int(row.metrics.impressions)
            day["clicks"] += int(row.metrics.clicks)
            day["cost_micros"] += int(row.metrics.cost_micros)
            day["conversions"] += float(row.metrics.conversions)
            day["convValue"] += float(row.metrics.conversions_value)
            tcpa_micros = int(row.metrics.average_target_cpa_micros or 0)
            if tcpa_micros > 0:
                weight = max(int(row.metrics.impressions), 1)
                day["target_cpa_weighted"] += tcpa_micros * weight
                day["target_cpa_weight"] += weight

    # CPA desejado = o valor CONFIGURADO na campanha (fixo), não a métrica
    # "average_target_cpa", que é uma média que o Google calcula leilão a leilão e
    # varia todo dia. A média só é usada quando a campanha não tem CPA configurado
    # nela mesma (ex.: estratégia de lances de portfólio).
    fallback_cpa = round(fallback_tcpa_micros / 1_000_000, 4) if fallback_tcpa_micros else 0

    # Preenche TODOS os dias do período, mesmo os sem impressões/cliques — orçamento
    # e CPA desejado são configuração da campanha, não métrica de desempenho, então
    # devem aparecer no histórico independentemente de ter havido atividade no dia.
    rows = []
    current = start
    while current <= end:
        d = current.isoformat()
        a = agg.get(d)
        if a:
            cost = a["cost_micros"] / 1_000_000
            clicks = a["clicks"]
            if fallback_tcpa_micros > 0:
                cpa, cpa_source = fallback_cpa, "config"
            elif a["target_cpa_weight"] > 0:
                cpa = round(a["target_cpa_weighted"] / a["target_cpa_weight"] / 1_000_000, 4)
                cpa_source = "metric"
            else:
                cpa, cpa_source = 0, "none"
            rows.append({
                "date": d,
                "impressions": a["impressions"],
                "clicks": clicks,
                "conversions": round(a["conversions"], 2),
                "convValue": round(a["convValue"], 2),
                "cpc": round(cost / clicks, 4) if clicks else 0,
                "cpa": cpa,
                "budget": fallback_budget,
                "cpaSource": cpa_source,
                "notes": "",
            })
        else:
            rows.append({
                "date": d,
                "impressions": 0,
                "clicks": 0,
                "conversions": 0,
                "convValue": 0,
                "cpc": 0,
                "cpa": fallback_cpa,
                "budget": fallback_budget,
                "cpaSource": "config" if fallback_tcpa_micros > 0 else "none",
                "notes": "",
            })
        current += timedelta(days=1)
    return {"currency": currency, "rows": rows}
