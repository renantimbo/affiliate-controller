import { useCallback, useEffect, useState } from 'react';
import { apiRequest, getToken, setToken } from '../apiClient';

export function useAuth() {
  const [user, setUser] = useState(null);
  const [connections, setConnections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setConnections([]);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest('/api/auth/me');
      setUser(data.user);
      setConnections(data.connections || []);
      setError('');
    } catch (e) {
      setToken(null);
      setUser(null);
      setConnections([]);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const auth = params.get('auth');
    if (auth === 'success') {
      const token = params.get('token');
      if (token) setToken(decodeURIComponent(token));
      params.delete('auth');
      params.delete('token');
      params.delete('msg');
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    } else if (auth === 'error') {
      setNotice(decodeURIComponent(params.get('msg') || 'Falha no login.'));
      params.delete('auth');
      params.delete('msg');
      window.history.replaceState({}, '', window.location.pathname);
    }
    refresh();
  }, [refresh]);

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch (e) { /* sessão já inválida */ }
    setToken(null);
    setUser(null);
    setConnections([]);
  };

  return { user, connections, loading, error, notice, dismissNotice: () => setNotice(''), refresh, logout };
}
