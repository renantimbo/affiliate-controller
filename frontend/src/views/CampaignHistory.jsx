import { useState } from 'react';
import {
  ArrowLeft, CalendarDays, Pencil, X, Check, Download,
  Eye, MousePointerClick, Percent, Target, CircleDollarSign, Tag, Receipt, TrendingDown,
} from 'lucide-react';
import { num, fmtMoney, fmtPct, fmtNum, fmtDateBR } from '../format';
import Field from '../components/Field.jsx';
import StatCard from '../components/StatCard.jsx';
import { exportCampaignHistoryCsv } from '../exportHistoryCsv.js';
import { currencySymbol } from '../googleAdsSync';

/**
 * Campos calculados automaticamente a partir dos dados importados.
 * As fórmulas seguem o modelo da planilha (Custo = Cliques × CPC Médio).
 */
const ctrOf = (e) => (num(e.impressions) > 0 ? num(e.clicks) / num(e.impressions) : null);
const costOf = (e) => num(e.clicks) * num(e.cpc);
const costPerConvOf = (e) => (num(e.conversions) > 0 ? costOf(e) / num(e.conversions) : null);

/** Tela de histórico diário de uma campanha (dados do Google Ads + observações editáveis). */
export default function CampaignHistory({ campaign, setData, onBack }) {
  const [editing, setEditing] = useState(null);

  const sym = currencySymbol(campaign.currency);
  const money = (v) => fmtMoney(v, sym);

  const rows = [...(campaign.history || [])].sort((a, b) => b.date.localeCompare(a.date));

  const saveNotes = () => {
    if (!editing) return;
    setData((d) => ({
      ...d,
      campaigns: d.campaigns.map((c) => (
        c.id === campaign.id
          ? {
              ...c,
              history: (c.history || []).map((h) => (
                h.id === editing.id ? { ...h, notes: editing.notes.trim() } : h
              )),
            }
          : c
      )),
    }));
    setEditing(null);
  };

  const totals = rows.reduce((a, e) => ({
    impressions: a.impressions + num(e.impressions),
    clicks: a.clicks + num(e.clicks),
    conversions: a.conversions + num(e.conversions),
    convValue: a.convValue + num(e.convValue),
    cost: a.cost + costOf(e),
  }), { impressions: 0, clicks: 0, conversions: 0, convValue: 0, cost: 0 });
  const totalCtr = totals.impressions > 0 ? totals.clicks / totals.impressions : null;
  const totalCpc = totals.clicks > 0 ? totals.cost / totals.clicks : null;
  const totalCostPerConv = totals.conversions > 0 ? totals.cost / totals.conversions : null;

  return (
    <div className="ec-view">
      <div className="ec-view-head ec-view-head-stack">
        <div className="ec-view-head-top">
          <h2>Histórico diário — {campaign.name || 'campanha'}</h2>
          <div className="ec-view-head-actions">
            <button
              type="button"
              className="ec-btn ec-btn-ghost"
              onClick={() => exportCampaignHistoryCsv(campaign)}
              disabled={rows.length === 0}
              title="Baixar histórico em CSV"
            >
              <Download size={14} /> Exportar CSV
            </button>
            <button type="button" className="ec-btn ec-btn-ghost" onClick={onBack}><ArrowLeft size={14} /> Voltar às campanhas</button>
          </div>
        </div>
        <p className="ec-view-sub">
          Os dados vêm do Google Ads; use <strong>Editar</strong> para incluir observações sobre alterações em cada dia.
        </p>
        {rows.length > 0 && (
          <div className="ec-history-summary">
            <div className="ec-history-summary-label">Resumo geral · {rows.length} {rows.length === 1 ? 'dia' : 'dias'}</div>
            <div className="ec-stats-row">
              <StatCard icon={Eye} label="Impressões" value={fmtNum(totals.impressions)} />
              <StatCard icon={MousePointerClick} label="Cliques" value={fmtNum(totals.clicks)} />
              <StatCard icon={Percent} label="CTR" value={fmtPct(totalCtr)} />
              <StatCard icon={Target} label="Conversões" value={fmtNum(totals.conversions)} />
              <StatCard icon={CircleDollarSign} label="Valor conv." value={money(totals.convValue)} tone="profit" />
              <StatCard icon={TrendingDown} label="Custo" value={money(totals.cost)} tone="loss" />
              <StatCard icon={Tag} label="CPC médio" value={totalCpc === null ? '—' : money(totalCpc)} />
              <StatCard icon={Receipt} label="Custo/conv." value={totalCostPerConv === null ? '—' : money(totalCostPerConv)} />
            </div>
          </div>
        )}
      </div>

      <div className="ec-card">
        <div className="ec-card-title">Registros ({rows.length})</div>
        {rows.length === 0 ? (
          <div className="ec-empty">
            <CalendarDays size={24} />
            <p>Nenhum registro ainda. Clique em Atualizar no card da campanha.</p>
          </div>
        ) : (
          <div className="ec-table-wrap ec-history-table-wrap">
            <table className="ec-table">
              <thead>
                <tr>
                  <th>Data</th><th>Impr.</th><th>Cliques</th><th>CTR</th><th>Conv.</th>
                  <th>Valor conv.</th><th>CPC médio</th><th>CPA desejado</th><th>Orçamento</th>
                  <th>Custo</th><th>Custo/conv.</th><th>Obs.</th><th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => {
                  const cpc = costPerConvOf(e);
                  return (
                    <tr key={e.id}>
                      <td className="mono">{fmtDateBR(e.date)}</td>
                      <td className="mono">{fmtNum(e.impressions)}</td>
                      <td className="mono">{fmtNum(e.clicks)}</td>
                      <td className="mono">{fmtPct(ctrOf(e))}</td>
                      <td className="mono">{fmtNum(e.conversions)}</td>
                      <td className="mono">{money(e.convValue)}</td>
                      <td className="mono">{money(e.cpc)}</td>
                      <td className="mono">{money(e.cpa)}</td>
                      <td className="mono">{money(e.budget)}</td>
                      <td className="mono">{money(costOf(e))}</td>
                      <td className="mono">{cpc === null ? '—' : money(cpc)}</td>
                      <td className="ec-history-notes" title={e.notes}>{e.notes || '—'}</td>
                      <td>
                        <button
                          type="button"
                          className="ec-btn ec-btn-ghost ec-btn-xs"
                          onClick={() => setEditing({ id: e.id, date: e.date, notes: e.notes || '' })}
                          title="Editar observações"
                        >
                          <Pencil size={12} /> Editar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <div className="ec-modal-backdrop" onClick={() => setEditing(null)}>
          <div className="ec-card ec-modal" onClick={(ev) => ev.stopPropagation()}>
            <div className="ec-card-title-row">
              <div className="ec-card-title">Observações — {fmtDateBR(editing.date)}</div>
              <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={() => setEditing(null)} aria-label="Fechar">
                <X size={14} />
              </button>
            </div>
            <Field label="Observações / alterações feitas neste dia" hint="Ex: subi orçamento, troquei criativo, pausou campanha…">
              <textarea
                className="ec-input ec-history-edit-notes"
                rows={4}
                value={editing.notes}
                onChange={(ev) => setEditing((s) => ({ ...s, notes: ev.target.value }))}
                placeholder="Descreva o que foi alterado neste dia…"
                autoFocus
              />
            </Field>
            <div className="ec-row-gap" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
              <button type="button" className="ec-btn ec-btn-ghost" onClick={() => setEditing(null)}>Cancelar</button>
              <button type="button" className="ec-btn ec-btn-primary" onClick={saveNotes}><Check size={14} /> Salvar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
