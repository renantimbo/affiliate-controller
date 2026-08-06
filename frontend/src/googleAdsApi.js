import { apiRequest } from './apiClient';

export const getMetrics = (
  connectionId,
  mccId,
  customerId,
  { startDate, endDate, days, campaignId = '', campaignName = '' } = {},
) => {
  const q = new URLSearchParams({
    connection_id: String(connectionId),
    mcc_id: mccId,
    customer_id: customerId,
  });
  if (startDate && endDate) {
    q.set('start_date', startDate);
    q.set('end_date', endDate);
  } else {
    q.set('days', String(days || 30));
  }
  if (campaignId) q.set('campaign_id', String(campaignId));
  if (campaignName) q.set('campaign_name', String(campaignName));
  return apiRequest(`/api/google-ads/metrics?${q}`);
};

export const syncConnection = (connectionId, campaigns = []) =>
  apiRequest(`/api/google-ads/connections/${connectionId}/sync`, {
    method: 'POST',
    body: JSON.stringify({ campaigns }),
  });
