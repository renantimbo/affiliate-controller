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
