export const API_BASE = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000';
const TOKEN_KEY = 'ac_session';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (options.blob) {
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.detail || `Erro ${res.status} ao falar com o backend`);
    }
    return res.blob();
  }
  if (res.status === 404) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(body?.detail || `Erro ${res.status} ao falar com o backend`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

export function fetchAvatarBlob() {
  return apiRequest('/api/auth/avatar', { blob: true });
}

export function startLogin() {
  window.location.href = `${API_BASE}/api/auth/google/start/login`;
}

export function startLinkAccount() {
  return apiRequest('/api/auth/google/link-url').then(({ url }) => {
    window.location.href = url;
  });
}
