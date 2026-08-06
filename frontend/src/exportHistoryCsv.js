import { num, fmtDateBR, round2 } from './format';

const ctrOf = (e) => (num(e.impressions) > 0 ? num(e.clicks) / num(e.impressions) : null);
const costOf = (e) => num(e.clicks) * num(e.cpc);
const costPerConvOf = (e) => (num(e.conversions) > 0 ? costOf(e) / num(e.conversions) : null);

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function intCsv(v) {
  return String(Math.round(num(v)));
}

function numCsv(v) {
  return round2(num(v)).toFixed(2).replace('.', ',');
}

function pctCsv(v) {
  if (v === null || !isFinite(v)) return '';
  return `${(v * 100).toFixed(2).replace('.', ',')}%`;
}

function slug(name) {
  return (name || 'campanha')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\w\s-]/gi, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 50) || 'campanha';
}

/** Gera e baixa CSV do histórico diário de uma campanha. Retorna false se não houver registros. */
export function exportCampaignHistoryCsv(campaign) {
  const history = [...(campaign.history || [])].sort((a, b) => a.date.localeCompare(b.date));
  if (!history.length) return false;

  const headers = [
    'Data',
    'Impressões',
    'Cliques',
    'CTR',
    'Conversões',
    'Valor conv.',
    'CPC médio',
    'CPA desejado',
    'Orçamento',
    'Custo',
    'Custo/conv.',
    'Observações',
  ];

  const lines = history.map((e) => {
    const cost = costOf(e);
    const costConv = costPerConvOf(e);
    return [
      fmtDateBR(e.date),
      intCsv(e.impressions),
      intCsv(e.clicks),
      pctCsv(ctrOf(e)),
      numCsv(e.conversions),
      numCsv(e.convValue),
      numCsv(e.cpc),
      numCsv(e.cpa),
      numCsv(e.budget),
      numCsv(cost),
      costConv === null ? '' : numCsv(costConv),
      e.notes || '',
    ].map(csvCell).join(';');
  });

  const csv = `\uFEFF${headers.join(';')}\r\n${lines.join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `historico-${slug(campaign.name)}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}
