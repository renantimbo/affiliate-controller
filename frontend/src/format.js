/**
 * Funções puras de formatação e cálculo numérico, sem dependência de UI.
 */

export const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/** Gera um id curto e razoavelmente único para produtos/lançamentos. */
export const uid = () => Math.random().toString(36).slice(2, 10);

/** Converte para número, tratando valores inválidos (NaN/Infinity/'') como 0. */
export const num = (v) => {
  const n = Number(v);
  return isFinite(n) ? n : 0;
};

/** Arredonda para 2 casas decimais. */
export const round2 = (v) => Math.round(v * 100) / 100;

/** Formata um valor como moeda (pt-BR), prefixado pelo símbolo informado. */
export function fmtMoney(v, symbol = 'US$') {
  return `${symbol} ${num(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Formata uma razão (0.25 -> "25,0%"). Retorna "—" para valores inválidos. */
export function fmtPct(v, decimals = 1) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return `${(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}%`;
}

/** Formata um número genérico (pt-BR) com até 2 casas decimais. */
export function fmtNum(v) {
  return num(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

/** Soma os valores de uma chave numérica em uma lista de objetos. */
export function sumBy(arr, key) {
  return arr.reduce((acc, x) => acc + num(x[key]), 0);
}

/** Exibe uma data ISO (YYYY-MM-DD) no formato brasileiro DD/MM/AAAA. */
export function fmtDateBR(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return isNaN(d) ? iso : d.toLocaleDateString('pt-BR');
}

/** Exibe timestamp (ms) no formato brasileiro DD/MM/AAAA. */
export function fmtTimestampBR(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
}

/** Converte ISO (YYYY-MM-DD) para DD/MM/AAAA. */
export function isoToDateBR(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Converte DD/MM/AAAA para ISO (YYYY-MM-DD). Retorna null se inválido. */
export function parseDateBR(str) {
  const m = String(str || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Aplica máscara DD/MM/AAAA enquanto o usuário digita. */
export function maskDateBRInput(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}
