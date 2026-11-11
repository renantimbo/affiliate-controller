import { useState, useMemo, useEffect } from 'react';
import {
  Package, Gauge, TrendingUp, TrendingDown, Rocket,
  RefreshCw, Loader2,
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ReferenceLine, Cell,
} from 'recharts';
import { MONTHS, num, round2, fmtMoney, fmtPct, fmtNum, fmtDateBR } from '../format';
import { toDisplayValue, resolveUsdRate, fetchUsdRate } from '../currency';
import { campaignMetrics, rowCost, rowRevenue, monthlyTotals, currentMonthKey } from '../metrics';
import { isIgnoredCampaignName, campaignStartIso, isoLocalDate } from '../googleAdsSync';
import Field from '../components/Field.jsx';
import StatCard from '../components/StatCard.jsx';

/** Tela financeira: totais, gráficos e metas — tudo derivado do histórico diário. */
export default function DashboardView({ data, setData, onOpenCampaignHistory }) {
  const { settings } = data;
  // Campanhas "aquecimento" nunca devem entrar nos totais/gráficos do dashboard.
  const campaigns = useMemo(
    () => data.campaigns.filter((c) => !isIgnoredCampaignName(c.googleAdsLink?.campaignName || c.name)),
    [data.campaigns],
  );

  const cur = settings.dashCurrency || 'US$';
  const usdRate = resolveUsdRate(settings.usdRate);
  const conv = (v) => toDisplayValue(v, cur, settings.usdRate);
  const money = (v) => fmtMoney(conv(v), cur);

  // Cotação automática: ao exibir em US$, busca a taxa atual de mercado.
  const [fetchingRate, setFetchingRate] = useState(false);
  const [rateMsg, setRateMsg] = useState('');
  const refreshRate = async () => {
    setFetchingRate(true);
    setRateMsg('');
    try {
      const rate = await fetchUsdRate();
      setData((d) => ({ ...d, settings: { ...d.settings, usdRate: rate } }));
      setRateMsg(`Atualizado: 1 US$ = R$ ${rate.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`);
    } catch (e) {
      setRateMsg('Não foi possível buscar a cotação agora.');
    } finally {
      setFetchingRate(false);
    }
  };

  useEffect(() => {
    if (cur === 'US$') refreshRate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur]);

  const campaignTotals = useMemo(
    () => campaigns.map((c) => ({ ...c, ...campaignMetrics(c) })),
    [campaigns],
  );

  // Só entram no gráfico campanhas com custo ou faturamento (senão a barra fica vazia/sem sentido);
  // ordenadas do melhor pro pior ROI, que é bem mais fácil de ler do que a ordem de criação.
  const chartCampaigns = useMemo(
    () => campaignTotals
      .filter((c) => c.cost > 0 || c.revenue > 0)
      .sort((a, b) => (b.roi ?? -Infinity) - (a.roi ?? -Infinity)),
    [campaignTotals],
  );

  // Produtos ativos com os totais de todo o histórico. "Dias ativa" = dias corridos
  // desde a data de início da campanha até hoje (contando o dia de início).
  const todayIso = isoLocalDate(new Date());
  const activeProducts = useMemo(
    () => campaigns
      .filter((c) => c.status === 'ativo')
      .map((c) => {
        const t = { impressions: 0, clicks: 0, cost: 0, conversions: 0, revenue: 0 };
        (c.history || []).forEach((r) => {
          const cost = rowCost(r);
          t.impressions += num(r.impressions);
          t.clicks += num(r.clicks);
          t.cost += cost;
          t.conversions += num(r.conversions);
          t.revenue += rowRevenue(r);
        });
        const startIso = campaignStartIso(c);
        const days = startIso
          ? Math.max(1, Math.round((new Date(`${todayIso}T00:00:00`) - new Date(`${startIso}T00:00:00`)) / 86400000) + 1)
          : null;
        return { id: c.id, name: c.name || 'Sem nome', ...t, days };
      })
      .sort((x, y) => y.cost - x.cost),
    [campaigns, todayIso],
  );
  const activeSum = activeProducts.reduce((a, p) => ({
    impressions: a.impressions + p.impressions, clicks: a.clicks + p.clicks, cost: a.cost + p.cost,
    conversions: a.conversions + p.conversions, revenue: a.revenue + p.revenue,
  }), { impressions: 0, clicks: 0, cost: 0, conversions: 0, revenue: 0 });

  const grand = campaignTotals.reduce((a, c) => ({ cost: a.cost + c.cost, revenue: a.revenue + c.revenue, profit: a.profit + c.profit }), { cost: 0, revenue: 0, profit: 0 });
  const grandRoi = grand.cost > 0 ? grand.profit / grand.cost : null;

  const monthly = useMemo(
    () => monthlyTotals(campaigns).map((m) => ({
      ...m,
      label: `${MONTHS[Number(m.key.slice(5, 7)) - 1]}/${m.key.slice(2, 4)}`,
      profit: round2(m.profit),
      goal: settings.goals?.[m.key] || null,
    })),
    [campaigns, settings.goals],
  );
  const monthKey = currentMonthKey();

  // Totais diários somando o histórico de TODAS as campanhas, dia a dia.
  const dailyTotals = useMemo(() => {
    const map = {};
    campaigns.forEach((c) => (c.history || []).forEach((r) => {
      if (!r.date) return;
      if (!map[r.date]) map[r.date] = { date: r.date, cost: 0, revenue: 0, conversions: 0 };
      map[r.date].cost += rowCost(r);
      map[r.date].revenue += rowRevenue(r);
      map[r.date].conversions += num(r.conversions);
    }));
    return Object.values(map)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((d) => {
        const profit = round2(d.revenue - d.cost);
        return {
          ...d,
          profit,
          roi: d.cost > 0 ? profit / d.cost : null,
          costPerConv: d.conversions > 0 ? d.cost / d.conversions : null,
        };
      });
  }, [campaigns]);

  return (
    <div className="ec-view">
      <div className="ec-view-head">
        <div>
          <h2>Dashboard</h2>
          <p className="ec-view-sub">Visão financeira de todas as campanhas. Os números são atualizados automaticamente a partir do histórico diário de cada campanha.</p>
        </div>
        <div className="ec-row-gap">
          <Field label="Moeda do dashboard">
            <select className="ec-select" value={cur} onChange={(e) => setData((d) => ({ ...d, settings: { ...d.settings, dashCurrency: e.target.value } }))}>
              <option value="US$">US$</option>
              <option value="R$">R$</option>
            </select>
          </Field>
          {cur === 'US$' && (
            <Field label="Cotação (R$ por US$)" hint={rateMsg || 'Cotação de mercado (USD→BRL)'}>
              <div className="ec-rate-row">
                <span className="ec-rate-value">{fetchingRate ? 'Buscando…' : `R$ ${num(usdRate).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`}</span>
                <button className="ec-btn ec-btn-ghost ec-btn-xs" onClick={refreshRate} disabled={fetchingRate} title="Atualizar cotação">
                  {fetchingRate ? <Loader2 size={13} className="ec-spin" /> : <RefreshCw size={13} />}
                  <span>Atualizar</span>
                </button>
              </div>
            </Field>
          )}
        </div>
      </div>

      <div className="ec-stats-row">
        <StatCard icon={TrendingDown} label="Total investido" value={money(grand.cost)} tone="loss" />
        <StatCard icon={TrendingUp} label="Total faturado" value={money(grand.revenue)} tone="profit" />
        <StatCard icon={Rocket} label="Resultado" value={money(grand.profit)} tone={grand.profit >= 0 ? 'profit' : 'loss'} />
        <StatCard icon={Gauge} label="ROI geral" value={fmtPct(grandRoi)} tone={grandRoi >= 0 ? 'profit' : 'loss'} />
      </div>

      {campaigns.length === 0 ? (
        <div className="ec-empty"><Package size={24} /><p>Conecte uma conta em Google Ads → Contas para ver os resultados aqui.</p></div>
      ) : (
        <>
          <div className="ec-card">
            <div className="ec-card-title">ROI por campanha</div>
            <p className="ec-field-hint" style={{ marginBottom: 8 }}>
              {chartCampaigns.length} campanha(s) com dados, do melhor pro pior ROI. Clique em uma barra para abrir o histórico.
            </p>
            {chartCampaigns.length === 0 ? (
              <div className="ec-empty"><p>Nenhuma campanha com custo ou faturamento registrado ainda.</p></div>
            ) : (
              <div className="ec-chart-wrap ec-chart-wrap-clickable" style={{ maxHeight: 480, overflowY: 'auto' }}>
                <ResponsiveContainer width="100%" height={Math.max(180, chartCampaigns.length * 32)}>
                  <BarChart data={chartCampaigns} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2B2F3A" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={[-1, 1]}
                      ticks={[-1, -0.5, 0, 0.5, 1]}
                      allowDataOverflow
                      tickFormatter={(v) => `${(v * 100).toFixed(0)}%`}
                      stroke="#5B6170"
                      fontSize={11}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={140}
                      stroke="#8B92A0"
                      fontSize={11}
                      tickFormatter={(name) => (name.length > 20 ? `${name.slice(0, 20)}…` : name)}
                    />
                    <Tooltip
                      formatter={(v) => fmtPct(v)}
                      contentStyle={{
                        background: '#1B1E25',
                        border: '1px solid #2B2F3A',
                        borderRadius: 8,
                        fontSize: 12,
                        color: '#ECEEF1',
                      }}
                      labelStyle={{ color: '#ECEEF1' }}
                      itemStyle={{ color: '#ECEEF1' }}
                    />
                    <ReferenceLine x={0} stroke="#5B6170" />
                    <Bar
                      dataKey="roi"
                      radius={[0, 4, 4, 0]}
                      cursor="pointer"
                      barSize={18}
                      onClick={(entry) => entry?.id && onOpenCampaignHistory?.(entry.id)}
                    >
                      {chartCampaigns.map((c, i) => <Cell key={c.id || i} fill={c.roi >= 0 ? '#36B37E' : '#FF6B5C'} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {monthly.length > 0 && (
            <div className="ec-card">
              <div className="ec-card-title">Custo vs. faturamento por mês</div>
              <div className="ec-chart-wrap">
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={monthly.map((m) => ({ ...m, cost: conv(m.cost), revenue: conv(m.revenue), goal: m.goal != null ? conv(m.goal) : null }))} margin={{ left: -10, right: 12, top: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2B2F3A" />
                    <XAxis dataKey="label" stroke="#8B92A0" fontSize={11} />
                    <YAxis stroke="#5B6170" fontSize={11} />
                    <Tooltip contentStyle={{ background: '#1B1E25', border: '1px solid #2B2F3A', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#ECEEF1' }} formatter={(v) => fmtMoney(v, cur)} />
                    <Line type="monotone" dataKey="cost" stroke="#FF6B5C" strokeWidth={2} dot={false} name="Custo" />
                    <Line type="monotone" dataKey="revenue" stroke="#36B37E" strokeWidth={2} dot={false} name="Faturamento" />
                    <Line type="monotone" dataKey="goal" stroke="#E3A73C" strokeWidth={1.5} strokeDasharray="4 3" dot={false} name="Meta" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="ec-card">
            <div className="ec-card-title">Resultado mês a mês</div>
            <p className="ec-field-hint" style={{ marginBottom: 8 }}>Soma do histórico de todas as campanhas, agrupada por mês (mais recente primeiro).</p>
            <div className="ec-table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table className="ec-table">
                <thead><tr><th>Mês</th><th>Investido</th><th>Faturado</th><th>Resultado</th><th>ROI</th><th>Conv.</th></tr></thead>
                <tbody>
                  {[...monthly].reverse().map((m) => (
                    <tr key={m.key} className={m.key === monthKey ? 'is-current' : ''}>
                      <td className="mono">{m.label}{m.key === monthKey ? ' (atual)' : ''}</td>
                      <td className="mono">{money(m.cost)}</td>
                      <td className="mono">{money(m.revenue)}</td>
                      <td className={`mono ${m.profit >= 0 ? 'pos' : 'neg'}`}>{money(m.profit)}</td>
                      <td className={`mono ${m.roi > 0 ? 'pos' : m.roi < 0 ? 'neg' : ''}`}>{fmtPct(m.roi)}</td>
                      <td className="mono">{fmtNum(m.conversions)}</td>
                    </tr>
                  ))}
                  {monthly.length === 0 && <tr><td colSpan={6} className="ec-table-empty">Nenhum registro no histórico ainda.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className="ec-card">
            <div className="ec-card-title">Resumo por campanha</div>
            <div className="ec-table-wrap">
              <table className="ec-table">
                <thead><tr><th>Campanha</th><th>Custo</th><th>Cliques</th><th>Conversões</th><th>Faturamento</th><th>Resultado</th><th>ROI</th></tr></thead>
                <tbody>
                  {campaignTotals.map((c) => (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td className="mono">{money(c.cost)}</td>
                      <td className="mono">{fmtNum(c.clicks)}</td>
                      <td className="mono">{fmtNum(c.conversions)}</td>
                      <td className="mono">{money(c.revenue)}</td>
                      <td className={`mono ${c.profit >= 0 ? 'pos' : 'neg'}`}>{money(c.profit)}</td>
                      <td className={`mono ${c.roi >= 0 ? 'pos' : 'neg'}`}>{fmtPct(c.roi)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="ec-card">
            <div className="ec-card-title">Produtos ativos ({activeProducts.length})</div>
            <p className="ec-field-hint" style={{ marginBottom: 8 }}>
              Totais de todo o período de cada produto ativo. Dias ativa = dias corridos desde a data de início da campanha.
            </p>
            <div className="ec-table-wrap">
              <table className="ec-table">
                <thead><tr><th>Produto</th><th>Dias ativa</th><th>Impressões</th><th>Cliques</th><th>Custo</th><th>Conversões</th><th>Valor conv.</th><th>Custo/conv.</th></tr></thead>
                <tbody>
                  {activeProducts.map((p) => (
                    <tr key={p.id}>
                      <td>
                        {onOpenCampaignHistory ? (
                          <button type="button" className="ec-daily-campaign" onClick={() => onOpenCampaignHistory(p.id)} title="Abrir o histórico desta campanha">{p.name}</button>
                        ) : p.name}
                      </td>
                      <td className="mono">{p.days === null ? '—' : fmtNum(p.days)}</td>
                      <td className="mono">{fmtNum(p.impressions)}</td>
                      <td className="mono">{fmtNum(p.clicks)}</td>
                      <td className="mono">{money(p.cost)}</td>
                      <td className="mono">{fmtNum(p.conversions)}</td>
                      <td className="mono">{money(p.revenue)}</td>
                      <td className="mono">{p.conversions > 0 ? money(p.cost / p.conversions) : '—'}</td>
                    </tr>
                  ))}
                  {activeProducts.length === 0 && <tr><td colSpan={8} className="ec-table-empty">Nenhum produto ativo.</td></tr>}
                  {activeProducts.length > 0 && (
                    <tr className="is-current">
                      <td>Total</td>
                      <td className="mono">—</td>
                      <td className="mono">{fmtNum(activeSum.impressions)}</td>
                      <td className="mono">{fmtNum(activeSum.clicks)}</td>
                      <td className="mono">{money(activeSum.cost)}</td>
                      <td className="mono">{fmtNum(activeSum.conversions)}</td>
                      <td className="mono">{money(activeSum.revenue)}</td>
                      <td className="mono">{activeSum.conversions > 0 ? money(activeSum.cost / activeSum.conversions) : '—'}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="ec-card">
            <div className="ec-card-title">Totais diários (todas as campanhas)</div>
            <p className="ec-field-hint" style={{ marginBottom: 8 }}>Soma do histórico de todas as campanhas, dia a dia.</p>
            <div className="ec-table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table className="ec-table">
                <thead><tr><th>Data</th><th>Custo</th><th>Conv.</th><th>Faturamento</th><th>Custo/Conv.</th><th>ROI</th></tr></thead>
                <tbody>
                  {dailyTotals.map((d) => (
                    <tr key={d.date}>
                      <td className="mono">{fmtDateBR(d.date)}</td>
                      <td className="mono">{money(d.cost)}</td>
                      <td className="mono">{fmtNum(d.conversions)}</td>
                      <td className="mono">{money(d.revenue)}</td>
                      <td className="mono">{d.costPerConv === null ? '—' : money(d.costPerConv)}</td>
                      <td className={`mono ${d.roi > 0 ? 'pos' : d.roi < 0 ? 'neg' : ''}`}>{fmtPct(d.roi, 0)}</td>
                    </tr>
                  ))}
                  {dailyTotals.length === 0 && <tr><td colSpan={6} className="ec-table-empty">Nenhum registro no histórico ainda.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
