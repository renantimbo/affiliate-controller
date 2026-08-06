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
