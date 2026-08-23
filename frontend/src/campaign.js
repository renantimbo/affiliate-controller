/** Modelo de campanha e configurações: fábrica de estado inicial. */
import { uid } from './format';

/** Configurações padrão usadas na primeira execução e como base no merge ao carregar. */
export function defaultSettings() {
  return {
    goals: {},
    dashCurrency: 'US$',
    usdRate: 5.4,
  };
}

/** Cria uma campanha vazia — os demais campos são preenchidos a partir dos dados do Google Ads. */
export function emptyCampaign() {
  return {
    id: uid(),
    name: '',
    status: 'ativo',
    currency: '',
    accountStatus: '',
    googleAdsCustomerId: '',
    googleAdsLink: { connectionId: null, mccId: '', customerId: '', campaignId: '', campaignName: '' },
    history: [],
    createdAt: Date.now(),
  };
}
