/**
 * Sincronização de campanhas com o Google Ads: mescla de histórico diário e
 * descoberta automática de campanhas (1 campanha real = 1 card no app).
 */
import { uid } from './format';
import { emptyCampaign } from './campaign';

export const BASE_CURRENCY = 'BRL';

/** Símbolo de moeda a partir do código retornado pela conta Google Ads (BRL -> R$, resto -> $). */
const CURRENCY_SYMBOLS = { BRL: 'R$', USD: 'US$', EUR: '€', GBP: '£' };
export function currencySymbol(currency) {
  const code = String(currency || 'BRL').toUpperCase();
  return CURRENCY_SYMBOLS[code] || code;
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
export function mergeHistory(existing, imported, todayIso = isoLocalDate(new Date())) {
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
    // CPA desejado e orçamento são a configuração ATUAL da campanha. Um dia que já
    // passou e já tem o valor configurado gravado fica congelado — senão mudar o CPA
    // hoje reescreveria todo o histórico com o valor novo.
    const frozen = prev?.cpaSource === 'config' && row.date < todayIso;
    byDate.set(row.date, {
      id: prev?.id || uid(),
      date: row.date,
      impressions: row.impressions,
      clicks: row.clicks,
      conversions: manual ? prev.conversions : row.conversions,
      convValue: manual ? prev.convValue : row.convValue,
      cpc: row.cpc,
      cpa: frozen ? prev.cpa : (row.cpa ?? prev?.cpa ?? 0),
      budget: frozen ? prev.budget : (row.budget ?? prev?.budget ?? 0),
      cpaSource: frozen ? prev.cpaSource : (row.cpaSource || prev?.cpaSource || ''),
      notes: prev?.notes || row.notes || '',
      manualConversions: manual,
    });
  });
  return Array.from(byDate.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** Lista plana de campanhas descobertas numa conexão (todas as MCCs/contas, incluindo diretas). */
export function flattenCampaigns(connection) {
  const out = [];
  const mccs = connection.mccs || [];
  const mccNameOf = (id) => {
    const m = mccs.find((x) => x.mccId === id);
    return m ? (m.name || `MCC ${id}`) : '';
  };
  Object.entries(connection.accountsByMcc || {}).forEach(([mccKey, accounts]) => {
    (accounts || []).forEach((acc) => {
      const mccId = acc.mccId || (mccKey === '_standalone' ? acc.customerId : mccKey);
      // Conta avulsa (ex.: suspensa e desvinculada) usa a MCC da conexão, se ela tiver só uma.
      const mccName = mccKey === '_standalone'
        ? (mccs.length === 1 ? mccNameOf(mccs[0].mccId) : '')
        : mccNameOf(mccKey);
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
          mccName,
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

/** Teto de dias por consulta (limite do endpoint /metrics do backend). */
const MAX_RANGE_DAYS = 365;
/**
 * Campanhas com histórico completo só rebuscam os últimos dias: conversões de
 * afiliado podem ser atribuídas com atraso, mas dias antigos não mudam mais.
 */
export const RECENT_REFRESH_DAYS = 90;

const addDays = (date, n) => { const d = new Date(date); d.setDate(d.getDate() + n); return d; };
const fromIso = (iso) => new Date(`${iso}T00:00:00`);

/**
 * Quebra o período [startIso, hoje] em blocos de até 365 dias, para buscar o
 * histórico de TODO o tempo da campanha (não só o último ano). Sem data de
 * início, cai no último ano.
 */
export function historyChunks(startIso, endDate = new Date()) {
  const end = fromIso(isoLocalDate(endDate));
  let cur = startIso ? fromIso(startIso) : addDays(end, -(MAX_RANGE_DAYS - 1));
  if (cur > end) cur = end;
  const chunks = [];
  while (cur <= end) {
    const chunkEnd = addDays(cur, MAX_RANGE_DAYS - 1);
    const last = chunkEnd < end ? chunkEnd : end;
    chunks.push({ startDate: isoLocalDate(cur), endDate: isoLocalDate(last) });
    cur = addDays(last, 1);
  }
  return chunks;
}

/** Data de início (YYYY-MM-DD) usada para o histórico de uma campanha do app. */
export function campaignStartIso(campaign) {
  return campaign.createdAt ? isoLocalDate(new Date(campaign.createdAt)) : null;
}

/**
 * Histórico completo = começa no dia de início da campanha e não tem dias
 * faltando no meio (o backend devolve todos os dias do período, mesmo sem gasto).
 */
export function isHistoryComplete(campaign) {
  const dates = Array.from(new Set((campaign.history || []).map((r) => r.date))).sort();
  if (!dates.length) return false;
  const startIso = campaignStartIso(campaign);
  if (startIso && dates[0] > startIso) return false;
  const span = Math.round((fromIso(dates[dates.length - 1]) - fromIso(dates[0])) / 86400000) + 1;
  return span === dates.length;
}

/**
 * Períodos a buscar no Google Ads para uma campanha já existente:
 * - histórico incompleto (falta o começo ou tem buracos) ou gravado no formato
 *   antigo do CPA desejado -> todo o período desde o início;
 * - ativa e completa -> só os últimos RECENT_REFRESH_DAYS dias;
 * - pausada/removida e completa -> nada.
 * `full: true` força buscar tudo (botão "Atualizar" de uma campanha).
 */
export function historyRefreshRanges(campaign, { full = false } = {}) {
  const startIso = campaignStartIso(campaign);
  // Linhas sem `cpaSource` foram gravadas antes do CPA desejado passar a ser o valor
  // configurado (antes misturava a média diária do Google): rebusca tudo uma vez.
  const legacyCpa = (campaign.history || []).some((r) => !r.cpaSource);
  if (full || legacyCpa || !isHistoryComplete(campaign)) return historyChunks(startIso);
  if (campaign.status !== 'ativo') return [];
  const recent = isoLocalDate(addDays(new Date(), -(RECENT_REFRESH_DAYS - 1)));
  return historyChunks(startIso && startIso > recent ? startIso : recent);
}

/** Roda `fn` sobre os itens com no máximo `limit` execuções ao mesmo tempo. */
export async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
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
    // Nome da conta/MCC guardado na campanha: assim aparece para qualquer login,
    // mesmo quem não tem a conexão que enxerga essa conta.
    const accountName = found.accountName || c.accountName || '';
    const mccName = found.mccName || c.mccName || '';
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
      && accountName === (c.accountName || '') && mccName === (c.mccName || '')
    ) return c;
    return { ...c, status, createdAt, currency, accountStatus, accountName, mccName, googleAdsLink };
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
    accountName: discovered.accountName || '',
    mccName: discovered.mccName || '',
    googleAdsLink: {
      connectionId: discovered.connectionId,
      mccId: discovered.mccId,
      customerId: discovered.customerId,
      campaignId: discovered.campaignId,
      campaignName: discovered.campaignName,
    },
  };
}
