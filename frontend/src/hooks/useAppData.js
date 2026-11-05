import { useState, useEffect, useRef, useCallback } from 'react';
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

const isConflict = (e) => e?.status === 409;
const MAX_COMMIT_RETRIES = 3;

export const CONFLICT_NOTICE = 'Os dados foram alterados em outra aba ou dispositivo e foram recarregados. '
  + 'A última alteração feita aqui não foi salva — confira e refaça se precisar.';

/**
 * Carrega os dados do backend (quando `enabled`, ou seja, com usuário logado) e
 * os persiste automaticamente.
 *
 * Todos os dados ficam num único bloco no servidor, então toda gravação leva a
 * versão em que se baseou. Se outra aba/dispositivo salvou depois, o servidor
 * recusa (409) e esta aba recarrega a versão atual em vez de sobrescrevê-la —
 * antes disso, uma aba esquecida aberta com dados antigos apagava tudo o que
 * tinha sido feito depois dela (inclusive vendas lançadas manualmente).
 */
export function useAppData(enabled = true) {
  const [data, setData] = useState(emptyState);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const saveTimer = useRef(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const versionRef = useRef(0);
  // JSON da última versão confirmada pelo servidor: evita regravar o que não mudou
  // e diz se há alteração local pendente.
  const savedJsonRef = useRef(null);
  // Fila de gravações: uma de cada vez, sempre com a versão mais recente.
  const queueRef = useRef(Promise.resolve());

  /** Adota um item vindo do servidor ({value, version}) como estado atual. */
  const adoptServer = useCallback((item) => {
    const next = item?.value ? normalizeData(JSON.parse(item.value)) : emptyState();
    versionRef.current = item?.version || 0;
    savedJsonRef.current = JSON.stringify(next);
    dataRef.current = next;
    setData(next);
    return next;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      // storage.get devolve null quando a chave ainda não existe (404).
      adoptServer(await storage.get(STORAGE_KEY));
      setLoaded(true);
    } catch (e) {
      // Sem `loaded`, nada é gravado: nunca salvar um estado vazio por cima dos
      // dados reais só porque a leitura falhou.
      setLoadError(e.message || 'Não foi possível carregar os dados.');
    } finally {
      setLoading(false);
    }
  }, [adoptServer]);

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  const enqueue = (task) => {
    const run = queueRef.current.then(task, task);
    queueRef.current = run.catch(() => {});
    return run;
  };

  /** Grava `value` na versão atual. Lança o erro (inclusive 409) para quem chamou. */
  const persist = async (value) => {
    const json = JSON.stringify(value);
    if (json === savedJsonRef.current) return;
    const res = await storage.set(STORAGE_KEY, json, versionRef.current);
    versionRef.current = res.version;
    savedJsonRef.current = json;
  };

  // Gravação automática (com debounce) de alterações feitas via setData.
  useEffect(() => {
    if (!loaded) return undefined;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      enqueue(async () => {
        try {
          await persist(dataRef.current);
        } catch (e) {
          if (isConflict(e)) {
            adoptServer(e.body?.current);
            setNotice(CONFLICT_NOTICE);
          }
        }
      });
    }, 350);
    return () => clearTimeout(saveTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, loaded]);

  // Ao voltar para a aba, busca a versão do servidor se ela mudou e não há nada
  // pendente aqui — assim uma aba que ficou aberta não trabalha com dados velhos.
  useEffect(() => {
    if (!loaded) return undefined;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      enqueue(async () => {
        if (JSON.stringify(dataRef.current) !== savedJsonRef.current) return;
        try {
          const item = await storage.get(STORAGE_KEY);
          if (item && item.version !== versionRef.current) adoptServer(item);
        } catch (e) { /* tenta de novo na próxima vez */ }
      });
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // Salvamento de emergência ao sair da página (login/logout com Google navegam a
  // página inteira pra fora e de volta, o que destrói o debounce acima antes dele
  // disparar). Só manda se houver alteração pendente, e com a versão lida: se a
  // aba estiver desatualizada, o servidor recusa em vez de sobrescrever.
  // Só é confiável para payloads pequenos (limite de ~64KB do keepalive) —
  // atualizações grandes devem usar commit() abaixo.
  useEffect(() => {
    if (!loaded) return undefined;
    const flush = () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const json = JSON.stringify(dataRef.current);
      if (json === savedJsonRef.current) return;
      const token = getToken();
      fetch(`${API_BASE}/api/storage/${encodeURIComponent(STORAGE_KEY)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ value: json, shared: false, baseVersion: versionRef.current }),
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

  /**
   * Aplica uma atualização e já salva no backend imediatamente (aguardado, sem
   * debounce). Se outra aba/dispositivo salvou antes, recarrega a versão do
   * servidor e reaplica o `updater` sobre ela — por isso passe sempre uma função
   * que derive o novo estado do estado recebido. Use para mudanças importantes
   * (ex.: descoberta de campanhas, ajuste manual de vendas).
   */
  const commit = (updater) => enqueue(async () => {
    if (!loaded) throw new Error('Os dados ainda não foram carregados do servidor.');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    for (let attempt = 0; ; attempt += 1) {
      const next = typeof updater === 'function' ? updater(dataRef.current) : updater;
      dataRef.current = next;
      setData(next);
      try {
        // Sem engolir erro de propósito: se a gravação falhar, quem chamou precisa
        // saber — do contrário a tela mostra "sucesso" sem ter salvo nada.
        await persist(next);
        return next;
      } catch (e) {
        if (!isConflict(e) || typeof updater !== 'function' || attempt >= MAX_COMMIT_RETRIES) {
          if (isConflict(e)) {
            adoptServer(e.body?.current);
            setNotice(CONFLICT_NOTICE);
          }
          throw e;
        }
        adoptServer(e.body?.current);
      }
    }
  });

  return {
    data, setData, commit, loading: enabled && loading, loadError, reload: load,
    notice, dismissNotice: () => setNotice(''),
  };
}
