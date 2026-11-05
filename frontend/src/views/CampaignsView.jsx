import { useState, useMemo, useRef, useEffect } from 'react';
import {
  Trash2, CalendarDays,
  RefreshCw, Loader2, Package,
} from 'lucide-react';
import { fmtTimestampBR, fmtMoney, fmtPct } from '../format';
import { campaignMetrics } from '../metrics';
import { getMetrics, syncConnection } from '../googleAdsApi';
import {
  mergeHistory, flattenCampaigns, campaignKey, campaignLinkKey, buildCampaignFromDiscovered, mccLabel,
  dedupeCampaigns, syncCampaignMeta, isIgnoredCampaignName, removeIgnoredCampaigns, historyDateRange,
  isoLocalDate, trimHistoryToStart, currencySymbol, isAccountActive,
} from '../googleAdsSync';
import CampaignHistory from './CampaignHistory.jsx';
import BackupRestoreButtons from '../components/BackupRestoreButtons.jsx';

const STATUS_LABELS = { ativo: 'Ativo', pausado: 'Pausado', testando: 'Testando' };

/**
 * Tela de campanhas: cada card nasce automaticamente de uma campanha real do
 * Google Ads (1 campanha = 1 card), com o histórico buscado desde a data de
 * início da campanha (limite de 365 dias da API). "Histórico" abre uma página
 * própria (CampaignHistory).
 */
export default function CampaignsView({
  data, campaigns, setData, commit, connections, onRefreshConnections, historyId, setHistoryId,
}) {
  const [discovering, setDiscovering] = useState(false);
  const [discoveryMsg, setDiscoveryMsg] = useState('');
  const [busy, setBusy] = useState({});
  const [msgs, setMsgs] = useState({});
  const hasRun = useRef(false);
  const hasCleaned = useRef(false);

  const historyCampaign = campaigns.find((c) => c.id === historyId) || null;

  const remove = async (id) => {
    if (!window.confirm('Remover esta campanha e seus lançamentos? Essa ação não pode ser desfeita.')) return;
    try {
      await commit((d) => ({
        ...d,
        campaigns: d.campaigns.filter((c) => c.id !== id),
        entries: d.entries.filter((e) => e.campaignId !== id),
      }));
    } catch (e) {
      alert(`Não foi possível remover: ${e.message}`);
    }
  };

  /** Busca no Google Ads o histórico diário de uma campanha (desde a criação). */
  const fetchCampaignHistory = async (c) => {
    const link = c.googleAdsLink;
    const startIso = c.createdAt ? isoLocalDate(new Date(c.createdAt)) : null;
    const { rows, currency } = await getMetrics(
      link.connectionId, link.mccId, link.customerId,
      { ...historyDateRange(startIso), campaignId: link.campaignId, campaignName: link.campaignName },
    );
    return { rows, currency, count: rows.length };
  };

  /**
   * Mescla o que veio do Google Ads no histórico da campanha. Roda DENTRO do
   * commit(), sobre o estado mais recente — nunca sobre uma cópia tirada antes da
   * busca, senão ajustes manuais feitos nesse meio-tempo seriam sobrescritos.
   */
  const applyFetchedHistory = (c, fetched) => {
    const startIso = c.createdAt ? isoLocalDate(new Date(c.createdAt)) : null;
    const merged = mergeHistory(c.history, fetched.rows);
    return {
      ...c,
      currency: fetched.currency || c.currency,
      history: startIso ? merged.filter((r) => r.date >= startIso) : merged,
    };
  };

  const runDiscovery = async () => {
    if (discovering) return;
    setDiscovering(true);
    setDiscoveryMsg('');
    try {
      const synced = (await Promise.all(
        connections.map((c) => syncConnection(c.id, []).then((r) => r.connection).catch(() => null)),
      )).filter(Boolean);

      const discovered = synced.flatMap(flattenCampaigns).filter((c) => !isIgnoredCampaignName(c.campaignName));

      // A partir daqui, cada passo usa commit() (salva na hora, aguardado) em vez de
      // setData(), e sempre lê o resultado do passo anterior (`current`) — nunca a prop
      // `campaigns` capturada no início da função, que pode estar desatualizada.
      let current = data;
      if (discovered.length > 0) {
        current = await commit((d) => ({ ...d, campaigns: trimHistoryToStart(syncCampaignMeta(d.campaigns, discovered)) }));
      }

      // Atualiza o histórico das campanhas ativas que já existem (a criação de campanha
      // nova já busca o histórico dela; isso cobre as que já tinham card antes).
      const activeExisting = current.campaigns.filter((c) => c.status === 'ativo' && c.googleAdsLink?.connectionId && c.googleAdsLink?.customerId);
      const refreshed = await Promise.all(activeExisting.map(async (c) => {
        try {
          return { id: c.id, ...(await fetchCampaignHistory(c)) };
        } catch (e) {
          return null;
        }
      }));
      const refreshedById = new Map(refreshed.filter(Boolean).map((r) => [r.id, r]));
      if (refreshedById.size > 0) {
        current = await commit((d) => ({
          ...d,
          campaigns: d.campaigns.map((c) => (refreshedById.has(c.id) ? applyFetchedHistory(c, refreshedById.get(c.id)) : c)),
        }));
      }

      const existingKeys = new Set(current.campaigns.map(campaignLinkKey).filter(Boolean));
      const seenKeys = new Set();
      const newlyFound = discovered.filter((c) => {
        const key = campaignKey(c);
        if (existingKeys.has(key) || seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      });

      const parts = [];
      if (!synced.length) parts.push('Nenhuma conexão Google Ads sincronizada.');
      if (refreshedById.size > 0) parts.push(`histórico de ${refreshedById.size} campanha(s) ativa(s) atualizado`);
      if (newlyFound.length === 0) {
        setDiscoveryMsg(parts.length ? `${parts.join(', ')}.` : 'Status das campanhas atualizado. Nenhuma campanha nova encontrada.');
      } else {
        const newCampaigns = await Promise.all(newlyFound.map(async (found) => {
          const base = buildCampaignFromDiscovered(found);
          try {
            const { rows, currency } = await getMetrics(
              found.connectionId, found.mccId, found.customerId,
              { ...historyDateRange(found.campaignStartDate), campaignId: found.campaignId, campaignName: found.campaignName },
            );
            return { ...base, currency: currency || base.currency, history: mergeHistory([], rows) };
          } catch (e) {
            return base;
          }
        }));
        await commit((d) => {
          // Se outra aba já criou alguma dessas campanhas, não duplica.
          const have = new Set(d.campaigns.map(campaignLinkKey).filter(Boolean));
          const toAdd = newCampaigns.filter((c) => !have.has(campaignLinkKey(c)));
          return { ...d, campaigns: [...toAdd, ...d.campaigns] };
        });
        parts.push(`${newCampaigns.length} campanha(s) nova(s) criada(s)`);
        setDiscoveryMsg(`${parts.join(', ')}.`);
      }
    } catch (e) {
      setDiscoveryMsg(e.message);
    } finally {
      setDiscovering(false);
      onRefreshConnections?.();
    }
  };

  useEffect(() => {
    if (hasCleaned.current) return;
    hasCleaned.current = true;
    const cleaned = dedupeCampaigns(removeIgnoredCampaigns(campaigns));
    if (cleaned.length !== campaigns.length) {
      // Recalcula sobre o estado mais recente (d), não sobre a cópia da montagem.
      commit((d) => ({ ...d, campaigns: dedupeCampaigns(removeIgnoredCampaigns(d.campaigns)) })).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;
    if (connections.length > 0) runDiscovery();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshOne = async (c) => {
    const link = c.googleAdsLink;
    if (!link?.connectionId || !link?.customerId) return;
    setBusy((b) => ({ ...b, [c.id]: true }));
    setMsgs((m) => ({ ...m, [c.id]: '' }));
    try {
      const fetched = await fetchCampaignHistory(c);
      await commit((d) => ({
        ...d,
        campaigns: d.campaigns.map((x) => (x.id === c.id ? applyFetchedHistory(x, fetched) : x)),
      }));
      setMsgs((m) => ({ ...m, [c.id]: `${fetched.count} dia(s) atualizado(s).` }));
    } catch (e) {
      setMsgs((m) => ({ ...m, [c.id]: e.message }));
    } finally {
      setBusy((b) => ({ ...b, [c.id]: false }));
    }
  };

  // Campanha de conta suspensa não aparece: a conta suspende tudo dela junto,
  // independentemente do status individual de cada campanha.
  const visibleCampaigns = useMemo(
    () => campaigns.filter(isAccountActive),
    [campaigns],
  );

  const sortedCampaigns = useMemo(
    () => [...visibleCampaigns].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    [visibleCampaigns],
  );

  const groupedCampaigns = useMemo(() => {
    const groups = new Map();
    sortedCampaigns.forEach((c) => {
      const link = c.googleAdsLink;
      const key = link?.connectionId && link?.mccId ? `${link.connectionId}:${link.mccId}` : 'sem-mcc';
      if (!groups.has(key)) {
        groups.set(key, { key, label: mccLabel(link, connections), items: [] });
      }
      groups.get(key).items.push(c);
    });
    return Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }, [sortedCampaigns, connections]);

  if (historyCampaign) {
    return <CampaignHistory campaign={historyCampaign} commit={commit} onBack={() => setHistoryId(null)} />;
  }

  return (
    <div className="ec-view">
      <div className="ec-view-head">
        <div>
          <h2>Campanhas</h2>
          <p className="ec-view-sub">
            Cada campanha nasce automaticamente a partir do Google Ads, com o histórico buscado desde
            a data de início da campanha.
          </p>
        </div>
        <div className="ec-row-gap">
          <BackupRestoreButtons data={data} setData={setData} />
          <button type="button" className="ec-btn ec-btn-primary" onClick={runDiscovery} disabled={discovering}>
            {discovering ? <Loader2 size={15} className="ec-spin" /> : <RefreshCw size={15} />} Atualizar campanhas
          </button>
        </div>
      </div>

      {discoveryMsg && <div className="ec-card" style={{ marginBottom: 12 }}><p className="ec-field-hint">{discoveryMsg}</p></div>}

      {visibleCampaigns.length === 0 ? (
        <div className="ec-empty">
          <Package size={26} />
          <p>
            {campaigns.length > 0
              ? 'Todas as campanhas pertencem a contas suspensas no momento.'
              : 'Nenhuma campanha ainda. Conecte uma conta em '}
            {campaigns.length === 0 && <strong>Google Ads → Contas</strong>}
            {campaigns.length === 0 && ' para que suas campanhas apareçam aqui automaticamente.'}
          </p>
        </div>
      ) : (
        groupedCampaigns.map((group) => (
          <div key={group.key} className="ec-product-mcc-group" style={{ marginBottom: 22 }}>
            <div className="ec-card-title-row">
              <div className="ec-card-title">{group.label}</div>
              <span className="ec-field-hint">{group.items.length} campanha(s)</span>
            </div>
            <div className="ec-product-grid">
              {group.items.map((c) => {
                const m = campaignMetrics(c);
                const sym = currencySymbol(c.currency);
                return (
                  <div key={c.id} className="ec-product-card">
                    <div className="ec-product-top">
                      <span className={`ec-status-tag ${c.status}`} title="Status sincronizado do Google Ads">{STATUS_LABELS[c.status] || STATUS_LABELS.pausado}</span>
                    </div>
                    <h3>{c.name || 'Sem nome'}</h3>
                    <p className="ec-product-created">Criada em {fmtTimestampBR(c.createdAt)}</p>
                    <div className="ec-product-meta">
                      <span>Investido <strong>{fmtMoney(m.cost, sym)}</strong></span>
                      <span>Faturado <strong>{fmtMoney(m.revenue, sym)}</strong></span>
                    </div>
                    <div className="ec-product-meta">
                      <span>Resultado <strong>{fmtMoney(m.profit, sym)}</strong></span>
                      <span>ROI <strong>{fmtPct(m.roi)}</strong></span>
                    </div>
                    <div className="ec-product-actions">
                      <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={() => refreshOne(c)} disabled={busy[c.id]} title="Buscar dados no Google Ads desde a criação da campanha">
                        {busy[c.id] ? <Loader2 size={12} className="ec-spin" /> : <RefreshCw size={12} />} Atualizar
                      </button>
                      <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={() => setHistoryId(c.id)} title="Histórico diário de desempenho">
                        <CalendarDays size={12} /> Histórico{c.history?.length ? ` (${c.history.length})` : ''}
                      </button>
                      <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs ec-danger" onClick={() => remove(c.id)} title="Remover campanha"><Trash2 size={12} /></button>
                    </div>
                    {msgs[c.id] && <p className="ec-field-hint">{msgs[c.id]}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
