/**
 * Métricas financeiras derivadas do histórico diário das campanhas.
 *
 * O histórico (campaign.history) é a fonte única de verdade: o Dashboard e o
 * ticker do cabeçalho calculam todos os totais a partir dele, então qualquer
 * alteração nos registros diários se reflete automaticamente.
 *
 * Fórmulas (espelham a planilha): Custo = Cliques × CPC Médio;
 * Faturamento = Valor total das conversões.
 */
import { num } from './format';

export const rowCost = (r) => num(r.clicks) * num(r.cpc);
export const rowRevenue = (r) => num(r.convValue);

/** Totais consolidados de uma campanha a partir do seu histórico. */
export function campaignMetrics(c) {
  const history = c.history || [];
  let cost = 0;
  let revenue = 0;
  let clicks = 0;
  let conversions = 0;
  for (const r of history) {
    cost += rowCost(r);
    revenue += rowRevenue(r);
    clicks += num(r.clicks);
    conversions += num(r.conversions);
  }
  const profit = revenue - cost;
  return { cost, revenue, clicks, conversions, profit, roi: cost > 0 ? profit / cost : null };
}

/** Soma investido/faturado/resultado de todas as campanhas. */
export function grandTotals(campaigns) {
  return campaigns.reduce(
    (acc, c) => {
      const m = campaignMetrics(c);
      return { cost: acc.cost + m.cost, revenue: acc.revenue + m.revenue, profit: acc.profit + m.profit };
    },
    { cost: 0, revenue: 0, profit: 0 },
  );
}

/** Chave YYYY-MM do mês corrente (horário local). */
export function currentMonthKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Totais agrupados por mês (YYYY-MM) somando o histórico de todas as campanhas,
 * em ordem cronológica. Cada item traz cost, revenue, profit e roi.
 */
export function monthlyTotals(campaigns) {
  const map = {};
  for (const c of campaigns) {
    for (const r of c.history || []) {
      if (!r.date) continue;
      const key = String(r.date).slice(0, 7);
      if (!map[key]) map[key] = { key, cost: 0, revenue: 0, conversions: 0 };
      map[key].cost += rowCost(r);
      map[key].revenue += rowRevenue(r);
      map[key].conversions += num(r.conversions);
    }
  }
  return Object.values(map)
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((m) => {
      const profit = m.revenue - m.cost;
      return { ...m, profit, roi: m.cost > 0 ? profit / m.cost : null };
    });
}

/**
 * Totais de todas as campanhas somando só os dias do histórico cuja data
 * (YYYY-MM-DD) começa com `datePrefix` — "2026" = ano, "2026-11" = mês,
 * "2026-11-05" = dia. Inclui cliques e impressões além dos valores.
 */
export function periodTotals(campaigns, datePrefix) {
  const t = { cost: 0, revenue: 0, clicks: 0, impressions: 0 };
  for (const c of campaigns) {
    for (const r of c.history || []) {
      if (!r.date || !String(r.date).startsWith(datePrefix)) continue;
      t.cost += rowCost(r);
      t.revenue += rowRevenue(r);
      t.clicks += num(r.clicks);
      t.impressions += num(r.impressions);
    }
  }
  const profit = t.revenue - t.cost;
  return { ...t, profit, roi: t.cost > 0 ? profit / t.cost : null };
}
