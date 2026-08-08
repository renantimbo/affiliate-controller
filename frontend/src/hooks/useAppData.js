import { useState, useEffect, useRef } from 'react';
import storage from '../storage';
import { API_BASE, getToken } from '../apiClient';
import { STORAGE_KEY } from '../constants';
import { defaultSettings } from '../campaign';

/** Estado inicial vazio do app. */
function emptyState() {
  return { campaigns: [], entries: [], settings: defaultSettings() };
}

/** Normaliza um objeto carregado/restaurado para a forma esperada do estado. */
export function normalizeData(parsed) {
  return {
    // "products" é o formato antigo (salvo antes de renomear produto->campanha);
    // mantido como fallback pra não perder dados já salvos ou backups .json antigos.
    campaigns: Array.isArray(parsed?.campaigns)
      ? parsed.campaigns
      : Array.isArray(parsed?.products) ? parsed.products : [],
    entries: Array.isArray(parsed?.entries) ? parsed.entries : [],
    settings: { ...defaultSettings(), ...(parsed?.settings || {}) },
  };
}

/**
 * Carrega os dados do backend uma vez e os persiste automaticamente (com
 * debounce) sempre que mudam. Retorna o estado, o setter e o status de loading.
 */
export function useAppData() {
  const [data, setData] = useState(emptyState);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const saveTimer = useRef(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get(STORAGE_KEY);
        if (res && res.value) setData(normalizeData(JSON.parse(res.value)));
      } catch (e) { /* sem dados salvos ainda */ }
      setLoaded(true);
      setLoading(false);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return undefined;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      storage.set(STORAGE_KEY, JSON.stringify(data)).catch(() => {});
    }, 350);
    return () => clearTimeout(saveTimer.current);
  }, [data, loaded]);

  // Login/logout com Google navegam a página pra fora e de volta (window.location.href),
  // o que destrói o debounce acima antes dele disparar. Isso força um salvamento
  // imediato (com keepalive, pra sobreviver ao descarregamento da página) sempre que
  // o usuário sai da página, garantindo que a última versão dos dados não se perca.
  useEffect(() => {
    if (!loaded) return undefined;
    const flush = () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const token = getToken();
      fetch(`${API_BASE}/api/storage/${encodeURIComponent(STORAGE_KEY)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ value: JSON.stringify(dataRef.current), shared: false }),
        keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
    };
  }, [loaded]);

  return { data, setData, loading };
}
