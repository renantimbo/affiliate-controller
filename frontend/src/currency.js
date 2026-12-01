/**
 * Conversão de moeda do dashboard.
 *
 * Todos os valores são armazenados em reais (moeda base). Quando o dashboard
 * está exibindo em US$, convertemos dividindo pela cotação (R$ por US$).
 */
import { num } from './format';

export const DEFAULT_USD_RATE = 5.4;

/** Garante uma cotação positiva, caindo para o padrão quando inválida. */
export function resolveUsdRate(usdRate) {
  return num(usdRate) > 0 ? num(usdRate) : DEFAULT_USD_RATE;
}

/** Converte um valor em reais para a moeda exibida no dashboard. */
export function toDisplayValue(valueBRL, currency, usdRate) {
  return currency === 'US$' ? num(valueBRL) / resolveUsdRate(usdRate) : num(valueBRL);
}

/**
 * Busca a cotação atual de USD→BRL (R$ por US$) na AwesomeAPI.
 * Lança erro quando a resposta é inválida; quem chama trata a falha.
 */
export async function fetchUsdRate() {
  const res = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL');
  if (!res.ok) throw new Error('resposta inválida');
  const json = await res.json();
  const bid = Number(json?.USDBRL?.bid);
  if (!isFinite(bid) || bid <= 0) throw new Error('cotação inválida');
  return Math.round(bid * 10000) / 10000;
}

/** Moeda em que os totais são somados (todo valor é convertido para ela antes de somar). */
export const BASE_CURRENCY_CODE = 'BRL';
const MONEY_FIELDS = ['cpc', 'convValue', 'cpa', 'budget'];

/**
 * Quantos reais vale 1 unidade da moeda `code` (código do Google Ads: BRL, USD,
 * EUR...). BRL ou vazio = 1. USD usa a cotação do dashboard; as demais vêm de
 * settings.fxRates. Devolve null quando não há cotação para a moeda.
 */
export function rateToBRL(code, settings) {
  const c = String(code || '').toUpperCase();
  if (!c || c === BASE_CURRENCY_CODE) return 1;
  if (c === 'USD') return resolveUsdRate(settings?.usdRate);
  const r = num(settings?.fxRates?.[c]);
  return r > 0 ? r : null;
}

/** Moedas (diferentes de BRL) usadas pelas campanhas. */
export function foreignCurrencies(campaigns) {
  const set = new Set();
  (campaigns || []).forEach((c) => {
    const code = String(c.currency || '').toUpperCase();
    if (code && code !== BASE_CURRENCY_CODE) set.add(code);
  });
  return Array.from(set).sort();
}

/**
 * Campanhas com os valores do histórico convertidos para reais, para poderem ser
 * somadas entre si (antes, uma conta em dólar entrava na soma como se fosse
 * real). Campanhas em BRL voltam como estão (mesmo objeto). Campanhas numa moeda
 * sem cotação também ficam como estão e entram em `missing`.
 */
export function campaignsInBRL(campaigns, settings) {
  const missing = new Set();
  const list = (campaigns || []).map((c) => {
    const code = String(c.currency || '').toUpperCase();
    if (!code || code === BASE_CURRENCY_CODE) return c;
    const rate = rateToBRL(code, settings);
    if (rate === null) { missing.add(code); return c; }
    return {
      ...c,
      currency: BASE_CURRENCY_CODE,
      history: (c.history || []).map((r) => {
        const out = { ...r };
        MONEY_FIELDS.forEach((f) => { if (r[f] !== undefined && r[f] !== null && r[f] !== '') out[f] = num(r[f]) * rate; });
        return out;
      }),
    };
  });
  return { campaigns: list, missing: Array.from(missing) };
}

/** Busca na AwesomeAPI quantos reais vale cada moeda de `codes` (ex.: ['USD','EUR']). */
export async function fetchRatesToBRL(codes) {
  const list = (codes || []).filter((c) => c && c !== BASE_CURRENCY_CODE);
  if (!list.length) return {};
  const res = await fetch(`https://economia.awesomeapi.com.br/json/last/${list.map((c) => `${c}-BRL`).join(',')}`);
  if (!res.ok) throw new Error('resposta inválida');
  const json = await res.json();
  const out = {};
  list.forEach((c) => {
    const bid = Number(json?.[`${c}BRL`]?.bid);
    if (isFinite(bid) && bid > 0) out[c] = Math.round(bid * 10000) / 10000;
  });
  return out;
}
