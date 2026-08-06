import { apiRequest } from './apiClient';

const storage = {
  async get(key, shared = false) {
    return apiRequest(`/api/storage/${encodeURIComponent(key)}?shared=${shared}`);
  },

  async set(key, value, shared = false) {
    return apiRequest(`/api/storage/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value, shared }),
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
