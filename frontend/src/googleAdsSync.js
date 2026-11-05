/**
 * Sincronização de campanhas com o Google Ads: mescla de histórico diário e
 * descoberta automática de campanhas (1 campanha real = 1 card no app).
 */
import { uid } from './format';
import { emptyCampaign } from './campaign';

export const BASE_CURRENCY = 'BRL';

/** Símbolo de moeda a partir do código retornado pela conta Google Ads (BRL -> R$, resto -> $). */
export function currencySymbol(currency) {
  return currency === 'BRL' ? 'R$' : '$';
}

const IGNORED_CAMPAIGN_NAMES = new Set(['aquecimento']);

/** Campanhas com esse nome nunca devem virar card nem aparecer no app. */
export function isIgnoredCampaignName(name) {
  return IGNORED_CAMPAIGN_NAMES.has((name || '').trim().toLowerCase());
}

/**
 * Mescla linhas de histórico importadas com as já existentes, por data
 * (preserva observações). Se o dia tiver sido corrigido manualmente
 * (manualConversions), mantém as conversões/valor digitados pelo usuário em
 * vez de sobrescrever com o que veio do Google Ads — o rastreamento às vezes
 * erra e o ajuste manual precisa "grudar" nas próximas atualizações.
 */
export function mergeHistory(existing, imported) {
  const byDate = new Map((existing || []).map((r) => [r.date, r]));
  imported.forEach((row) => {
    let prev = byDate.get(row.date);
    // Ao juntar duas cópias da mesma campanha (dedupeCampaigns), o ajuste manual
    // pode estar na cópia "importada" — não pode se perder. (Linhas vindas do
    // Google Ads nunca têm manualConversions, então isso não afeta a sincronização.)
    if (row.manualConversions && !prev?.manualConversions) {
      prev = { ...prev, ...row, id: prev?.id || row.id, notes: prev?.notes || row.notes || '' };
    }
    const manual = !!prev?.manualConversions;
    byDate.set(row.date, {
      id: prev?.id || uid(),
      date: row.date,
      impressions: row.impressions,
      clicks: row.clicks,
      conversions: manual ? prev.conversions : row.conversions,
      convValue: manual ? prev.convValue : row.convValue,
      cpc: row.cpc,
      cpa: row.cpa ?? prev?.cpa ?? 0,
      budget: row.budget ?? prev?.budget ?? 0,
      notes: prev?.notes || row.notes || '',
      manualConversions: manual,
    });
  });
  return Array.from(byDate.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** Lista plana de campanhas descobertas numa conexão (todas as MCCs/contas, incluindo diretas). */
export function flattenCampaigns(connection) {
  const out = [];
  Object.entries(connection.accountsByMcc || {}).forEach(([mccKey, accounts]) => {
    (accounts || []).forEach((acc) => {
      const mccId = acc.mccId || (mccKey === '_standalone' ? acc.customerId : mccKey);
      (acc.campaigns || []).forEach((camp) => {
        out.push({
          connectionId: connection.id,
          mccId,
          customerId: acc.customerId,
          campaignId: String(camp.id),
          campaignName: camp.name || '',
          campaignStatus: camp.status || '',
          campaignStartDate: camp.startDate || '',
          accountName: acc.name || '',
          accountStatus: acc.status || '',
          currency: acc.currency || '',
        });
      });
    });
  });
  return out;
}

/** Converte o status de campanha do Google Ads (ENABLED/PAUSED/...) para o status do app. */
export function mapCampaignStatus(campaignStatus) {
  return campaignStatus === 'ENABLED' ? 'ativo' : 'pausado';
}

/**
 * Uma campanha só deve aparecer se a CONTA dela estiver ativa — uma conta
 * suspensa (ex.: problema de pagamento/política) suspende todas as campanhas
 * dela junto, independentemente do status individual de cada campanha.
 * accountStatus vazio (campanha antiga, criada antes desse campo existir)
 * é tratado como ativo até a próxima sincronização preencher o valor real.
 */
export function isAccountActive(campaign) {
  return !campaign.accountStatus || campaign.accountStatus === 'ENABLED';
}

/** Timestamp (meia-noite local) a partir de uma data ISO (YYYY-MM-DD) do Google Ads. */
export function startDateToTimestamp(campaignStartDate) {
  return campaignStartDate ? new Date(`${campaignStartDate}T00:00:00`).getTime() : null;
}

/** Formata uma Date como YYYY-MM-DD no fuso local (evita o shift de dia do toISOString). */
export function isoLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MAX_RANGE_DAYS = 365;

/**
 * Intervalo pra buscar o histórico: desde a criação da campanha até hoje,
 * limitado a 365 dias (teto da própria API do Google Ads).
 */
export function historyDateRange(campaignStartDate) {
  const end = new Date();
  const cutoff = new Date(end);
  cutoff.setDate(cutoff.getDate() - (MAX_RANGE_DAYS - 1));
  const start = campaignStartDate ? new Date(`${campaignStartDate}T00:00:00`) : cutoff;
  const effectiveStart = start > cutoff ? start : cutoff;
  return { startDate: isoLocalDate(effectiveStart), endDate: isoLocalDate(end) };
}

/** Nome de exibição da MCC (ou conta direta) de um vínculo googleAdsLink. */
export function mccLabel(link, connections) {
  if (!link?.connectionId || !link?.mccId) return 'Sem conta vinculada';
  const conn = (connections || []).find((c) => c.id === link.connectionId);
  if (!conn) return `MCC ${link.mccId}`;
  const mcc = (conn.mccs || []).find((m) => m.mccId === link.mccId);
  if (mcc) return mcc.name || `MCC ${link.mccId}`;
  const standalone = (conn.accountsByMcc?._standalone || []).find((a) => a.customerId === link.mccId);
  if (standalone) return standalone.name || `Conta ${link.mccId}`;
  return `MCC ${link.mccId}`;
}

/**
 * Chave de identidade de uma campanha real: só customerId+campaignId, de
 * propósito SEM o connectionId. connectionId é o id interno da conexão OAuth
 * (muda toda vez que a conta é removida e reconectada, ex.: token expirado);
 * usar ele na chave faria o app achar que é uma campanha "nova" a cada
 * reconexão e duplicar tudo.
 */
export function campaignKey({ customerId, campaignId }) {
  return `${customerId}:${campaignId}`;
}

/** Mesma chave, mas extraída do googleAdsLink de uma campanha já criada no app. */
export function campaignLinkKey(campaign) {
  const link = campaign.googleAdsLink;
  if (!link?.connectionId || !link?.customerId || !link?.campaignId) return null;
  return campaignKey(link);
}

/** Remove campanhas ignoradas (ex.: "aquecimento") que já tenham sido criadas. */
export function removeIgnoredCampaigns(campaigns) {
  return campaigns.filter((c) => !isIgnoredCampaignName(c.googleAdsLink?.campaignName || c.name));
}

/**
 * Remove campanhas duplicadas (mesma campanha do Google Ads vinculada duas
 * vezes — ex.: conta que aparece como "standalone" e também como cliente de
 * uma MCC). Mescla o histórico dos duplicados antes de descartá-los, para não
 * perder dados.
 */
export function dedupeCampaigns(campaigns) {
  const order = [];
  const indexByKey = new Map();
  const withoutKey = [];
  campaigns.forEach((c) => {
    const key = campaignLinkKey(c);
    if (!key) { withoutKey.push(c); return; }
    if (indexByKey.has(key)) {
      const idx = indexByKey.get(key);
      const existing = order[idx];
      order[idx] = { ...existing, history: mergeHistory(existing.history, c.history || []) };
    } else {
      indexByKey.set(key, order.length);
      order.push(c);
    }
  });
  return [...order, ...withoutKey];
}

/**
 * Remove do histórico os dias anteriores à data de criação/início real da
 * campanha — cobre campanhas cujo histórico foi buscado antes de sabermos o
 * start_date_time real (ex.: com uma janela fixa de dias que ia mais pro
 * passado do que devia).
 */
export function trimHistoryToStart(campaigns) {
  return campaigns.map((c) => {
    if (!c.createdAt || !c.history?.length) return c;
    const startIso = isoLocalDate(new Date(c.createdAt));
    const trimmed = c.history.filter((r) => r.date >= startIso);
    return trimmed.length === c.history.length ? c : { ...c, history: trimmed };
  });
}

/**
 * Atualiza o status, a data de criação e o vínculo (googleAdsLink) das
 * campanhas existentes conforme os dados atuais no Google Ads. Refrescar o
 * googleAdsLink inteiro (não só status/createdAt/currency) é essencial: se a
 * conta foi removida e reconectada, connectionId muda, e sem isso os próximos
 * "Atualizar" tentariam usar uma conexão que não existe mais.
 */
export function syncCampaignMeta(campaigns, discovered) {
  const byKey = new Map(discovered.map((d) => [campaignKey(d), d]));
  return campaigns.map((c) => {
    const key = campaignLinkKey(c);
    const found = key && byKey.get(key);
    if (!found) return c;
    const status = mapCampaignStatus(found.campaignStatus);
    const createdAt = startDateToTimestamp(found.campaignStartDate) ?? c.createdAt;
    const currency = found.currency || c.currency;
    const accountStatus = found.accountStatus || c.accountStatus || '';
    const googleAdsLink = {
      connectionId: found.connectionId,
      mccId: found.mccId,
      customerId: found.customerId,
      campaignId: found.campaignId,
      campaignName: found.campaignName,
    };
    const linkChanged = JSON.stringify(googleAdsLink) !== JSON.stringify(c.googleAdsLink);
    if (
      status === c.status && createdAt === c.createdAt && currency === c.currency
      && accountStatus === c.accountStatus && !linkChanged
    ) return c;
    return { ...c, status, createdAt, currency, accountStatus, googleAdsLink };
  });
}

/** Cria uma campanha nova a partir de um descritor descoberto (nome = nome da campanha real). */
export function buildCampaignFromDiscovered(discovered) {
  return {
    ...emptyCampaign(),
    name: discovered.campaignName || `Campanha ${discovered.campaignId}`,
    status: mapCampaignStatus(discovered.campaignStatus),
    createdAt: startDateToTimestamp(discovered.campaignStartDate) ?? Date.now(),
    currency: discovered.currency || '',
    accountStatus: discovered.accountStatus || '',
    googleAdsLink: {
      connectionId: discovered.connectionId,
      mccId: discovered.mccId,
      customerId: discovered.customerId,
      campaignId: discovered.campaignId,
      campaignName: discovered.campaignName,
    },
  };
}
