import { apiRequest } from './apiClient';

const storage = {
  async get(key, shared = false) {
    return apiRequest(`/api/storage/${encodeURIComponent(key)}?shared=${shared}`);
  },

  /**
   * Grava `value` partindo da versão `baseVersion` (a que foi lida; 0 = chave nova).
   * Se outro cliente gravou depois, lança erro com status 409 e `err.body.current`.
   */
  async set(key, value, baseVersion, shared = false) {
    return apiRequest(`/api/storage/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value, shared, baseVersion }),
    });
  },

  async delete(key, shared = false) {
    return apiRequest(`/api/storage/${encodeURIComponent(key)}?shared=${shared}`, { method: 'DELETE' });
  },

  async list(prefix = '', shared = false) {
    return apiRequest(`/api/storage?prefix=${encodeURIComponent(prefix)}&shared=${shared}`);
  },
};

export default storage;
