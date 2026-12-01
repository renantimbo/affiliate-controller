import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, CalendarDays } from 'lucide-react';
import { num, fmtMoney, fmtPct, fmtNum, fmtDateBR } from '../format';
import { toDisplayValue, campaignsInBRL } from '../currency';
import { rowCost, rowRevenue } from '../metrics';
import { currencySymbol, removeIgnoredCampaigns } from '../googleAdsSync';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const STATUS_LABELS = { ativo: 'Ativo', pausado: 'Pausado', testando: 'Testando' };

/** Um dia "teve atividade" se houve qualquer gasto, clique, impressão ou conversão. */
const hasActivity = (r) => num(r.impressions) > 0 || num(r.clicks) > 0 || rowCost(r) > 0
  || num(r.conversions) > 0 || num(r.convValue) > 0;

const weekdayOf = (iso) => WEEKDAYS[new Date(`${iso}T00:00:00`).getDay()];

/**
 * Aba "Diário": lista de datas (mais recente primeiro) com os totais do dia;
 * ao expandir uma data, mostra as campanhas que tiveram atividade naquele dia
 * com os mesmos dados do histórico de cada campanha. Só visualização — ajustes
 * continuam no Histórico da campanha.
 */
export default function DailyView({ data, onOpenCampaignHistory }) {
  const [open, setOpen] = useState(() => new Set());
  const cur = data.settings.dashCurrency || 'US$';
  const totalMoney = (v) => fmtMoney(toDisplayValue(v, cur, data.settings.usdRate), cur);

  const days = useMemo(() => {
    const byDate = new Map();
    const original = removeIgnoredCampaigns(data.campaigns);
    // Totais do dia somam os valores em reais; cada linha continua na moeda da campanha.
    const inBRL = campaignsInBRL(original, data.settings).campaigns;
    original.forEach((c, i) => {
      const brlHistory = inBRL[i].history || [];
      (c.history || []).forEach((r, j) => {
        if (!r.date || !hasActivity(r)) return;
        if (!byDate.has(r.date)) byDate.set(r.date, []);
        byDate.get(r.date).push({ campaign: c, row: r, brl: brlHistory[j] || r });
      });
    });
    return Array.from(byDate.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([date, items]) => {
        const t = items.reduce((a, { row, brl }) => ({
          cost: a.cost + rowCost(brl),
          revenue: a.revenue + rowRevenue(brl),
          clicks: a.clicks + num(row.clicks),
          impressions: a.impressions + num(row.impressions),
          conversions: a.conversions + num(row.conversions),
        }), { cost: 0, revenue: 0, clicks: 0, impressions: 0, conversions: 0 });
        const profit = t.revenue - t.cost;
        return {
          date,
          items: items.sort((a, b) => rowCost(b.brl) - rowCost(a.brl)),
          totals: { ...t, profit, roi: t.cost > 0 ? profit / t.cost : null },
        };
      });
  }, [data.campaigns, data.settings]);

  const toggle = (date) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(date)) next.delete(date); else next.add(date);
    return next;
  });

  return (
    <div className="ec-view">
      <div className="ec-view-head">
        <div>
          <h2>Diário</h2>
          <p className="ec-view-sub">
            Resultado de cada dia somando todas as campanhas. Clique numa data para ver as campanhas que tiveram
            atividade naquele dia.
          </p>
        </div>
        {days.length > 0 && (
          <div className="ec-row-gap">
            <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={() => setOpen(new Set())} disabled={open.size === 0}>
              Recolher todos
            </button>
          </div>
        )}
      </div>

      {days.length === 0 ? (
        <div className="ec-empty">
          <CalendarDays size={26} />
          <p>Nenhum dia com atividade ainda. Os dados aparecem aqui depois que as campanhas são atualizadas.</p>
        </div>
      ) : (
        <div className="ec-daily-list">
          {days.map(({ date, items, totals }) => {
            const isOpen = open.has(date);
            return (
              <div key={date} className={`ec-daily-day ${isOpen ? 'is-open' : ''}`}>
                <button type="button" className="ec-daily-head" onClick={() => toggle(date)} aria-expanded={isOpen}>
                  <span className="ec-daily-chevron">{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
                  <span className="ec-daily-date">
                    <strong>{fmtDateBR(date)}</strong>
                    <span>{weekdayOf(date)} · {items.length} campanha(s)</span>
                  </span>
                  <span className="ec-daily-metrics">
                    <DayMetric label="Investido" value={totalMoney(totals.cost)} tone="loss" />
                    <DayMetric label="Faturado" value={totalMoney(totals.revenue)} tone="profit" />
                    <DayMetric label="Resultado" value={totalMoney(totals.profit)} tone={totals.profit >= 0 ? 'profit' : 'loss'} />
                    <DayMetric label="ROI" value={fmtPct(totals.roi)} tone={totals.roi === null ? '' : totals.roi >= 0 ? 'profit' : 'loss'} />
                    <DayMetric label="Cliques" value={fmtNum(totals.clicks)} />
                    <DayMetric label="Impr." value={fmtNum(totals.impressions)} />
                    <DayMetric label="Conv." value={fmtNum(totals.conversions)} />
                  </span>
                </button>

                {isOpen && (
                  <div className="ec-daily-body">
                    <table className="ec-table">
                      <thead>
                        <tr>
                          <th>Campanha</th><th>Status</th><th>Impr.</th><th>Cliques</th><th>CTR</th><th>Conv.</th>
                          <th>Valor conv.</th><th>CPC médio</th><th>CPA desejado</th><th>Orçamento</th>
                          <th>Custo</th><th>Custo/conv.</th><th>Resultado</th><th>Obs.</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map(({ campaign: c, row: r }) => {
                          const money = (v) => fmtMoney(v, currencySymbol(c.currency));
                          const cost = rowCost(r);
                          const profit = rowRevenue(r) - cost;
                          const manual = r.manualConversions ? ' *' : '';
                          return (
                            <tr key={c.id}>
                              <td>
                                <button
                                  type="button"
                                  className="ec-daily-campaign"
                                  onClick={() => onOpenCampaignHistory?.(c.id)}
                                  title="Abrir o histórico desta campanha"
                                >
                                  {c.name || 'Sem nome'}
                                </button>
                              </td>
                              <td><span className={`ec-status-tag ${c.status}`}>{STATUS_LABELS[c.status] || STATUS_LABELS.pausado}</span></td>
                              <td className="mono">{fmtNum(r.impressions)}</td>
                              <td className="mono">{fmtNum(r.clicks)}</td>
                              <td className="mono">{fmtPct(num(r.impressions) > 0 ? num(r.clicks) / num(r.impressions) : null)}</td>
                              <td className="mono" title={manual ? 'Ajustado manualmente' : ''}>{fmtNum(r.conversions)}{manual}</td>
                              <td className="mono" title={manual ? 'Ajustado manualmente' : ''}>{money(r.convValue)}{manual}</td>
                              <td className="mono">{money(r.cpc)}</td>
                              <td className="mono">{money(r.cpa)}</td>
                              <td className="mono">{money(r.budget)}</td>
                              <td className="mono">{money(cost)}</td>
                              <td className="mono">{num(r.conversions) > 0 ? money(cost / num(r.conversions)) : '—'}</td>
                              <td className={`mono ${profit >= 0 ? 'pos' : 'neg'}`}>{money(profit)}</td>
                              <td className="ec-history-notes" title={r.notes}>{r.notes || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DayMetric({ label, value, tone = '' }) {
  return (
    <span className="ec-daily-metric">
      <span>{label}</span>
      <strong className={tone}>{value}</strong>
    </span>
  );
}
