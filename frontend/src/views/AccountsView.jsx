import { useState } from 'react';
import {
  Link2, RefreshCw, Loader2, Trash2, Building2, ChevronRight, Megaphone,
} from 'lucide-react';
import { apiRequest, startLinkAccount } from '../apiClient';

function campaignLink(c) {
  if (c.googleAdsLink?.connectionId && c.googleAdsLink?.customerId) return c.googleAdsLink;
  if (c.googleAdsCustomerId) {
    return { connectionId: null, mccId: '', customerId: c.googleAdsCustomerId };
  }
  return null;
}

function campaignsForAccount(campaigns, connectionId, mccId, customerId) {
  return campaigns.filter((c) => {
    const link = campaignLink(c);
    if (!link) return false;
    if (link.connectionId && link.connectionId !== connectionId) return false;
    if (link.customerId !== customerId) return false;
    if (link.connectionId && (link.mccId || '') !== (mccId || '')) return false;
    return true;
  });
}

/**
 * Junta cada campanha descoberta no Google Ads com a campanha correspondente
 * já criada no app (1 campanha = 1 card), pra não listar a mesma campanha
 * duas vezes.
 */
function mergeCampaignRows(discovered, linkedCampaigns) {
  const byCampaignId = new Map(linkedCampaigns.map((c) => [String(c.googleAdsLink?.campaignId || ''), c]));
  const seen = new Set();
  const rows = (discovered || []).map((found) => {
    const id = String(found.id);
    seen.add(id);
    return { discovered: found, campaign: byCampaignId.get(id) || null };
  });
  linkedCampaigns.forEach((c) => {
    const id = String(c.googleAdsLink?.campaignId || '');
    if (id && !seen.has(id)) rows.push({ discovered: null, campaign: c });
  });
  return rows;
}

function mccSections(connection) {
  const sections = (connection.mccs || []).map((m) => ({
    mccId: m.mccId,
    name: m.name || 'MCC sem nome',
    currency: m.currency,
    accounts: connection.accountsByMcc?.[m.mccId] || [],
  }));
  const standalone = connection.accountsByMcc?._standalone || [];
  if (standalone.length) {
    sections.push({
      mccId: '_standalone',
      name: 'Contas diretas (sem MCC)',
      currency: '',
      accounts: standalone,
    });
  }
  return sections;
}

function toggleKey(set, key) {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export default function AccountsView({ connections, campaigns, setData, commit, onRefresh }) {
  const [busy, setBusy] = useState({});
  const [msg, setMsg] = useState('');
  const [openMccs, setOpenMccs] = useState(new Set());
  const [openAccounts, setOpenAccounts] = useState(new Set());

  const campaignList = campaigns || [];

  const sync = async (id) => {
    setBusy((b) => ({ ...b, [id]: true }));
    setMsg('');
    try {
      const res = await apiRequest(`/api/google-ads/connections/${id}/sync`, {
        method: 'POST',
        body: JSON.stringify({ campaigns: campaignList }),
      });
      if (res.campaigns?.length && commit) {
        const byId = Object.fromEntries(res.campaigns.map((c) => [c.id, c]));
        // Só o vínculo muda no auto-link; aplicar só ele sobre o estado atual evita
        // trocar a campanha inteira (e o histórico) pela cópia enviada ao servidor.
        await commit((d) => ({
          ...d,
          campaigns: d.campaigns.map((c) => (byId[c.id]
            ? { ...c, googleAdsLink: byId[c.id].googleAdsLink, googleAdsCustomerId: byId[c.id].googleAdsCustomerId }
            : c)),
        }));
      }
      await onRefresh();
      const linked = (res.autoLinks || []).filter((l) => l.status === 'linked');
      const ambiguous = (res.autoLinks || []).filter((l) => l.status === 'ambiguous');
      if (linked.length) {
        const names = linked.map((l) => l.entityName).join(', ');
        setMsg(`Contas atualizadas. ${linked.length} campanha(s) vinculada(s) automaticamente: ${names}.`);
      } else if (ambiguous.length) {
        setMsg('Contas atualizadas. Algumas campanhas têm nome igual em mais de uma conta — verifique manualmente.');
      } else {
        setMsg('Contas atualizadas.');
      }
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  };

  const remove = async (id, email) => {
    if (!window.confirm(`Remover a conta Google ${email || id}?`)) return;
    try {
      await apiRequest(`/api/auth/connections/${id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (e) {
      setMsg(e.message);
    }
  };

  const linkedCountFor = (connectionId) => campaignList.filter((c) => campaignLink(c)?.connectionId === connectionId).length;

  return (
    <div className="ec-view">
      <div className="ec-view-head">
        <div>
          <h2>Contas Google Ads</h2>
          <p className="ec-view-sub">
            Expanda cada MCC e conta para ver as campanhas e seus status. Clique em <strong>Atualizar contas</strong>
            {' '}pra buscar campanhas novas e atualizar o status das existentes.
          </p>
        </div>
        <button type="button" className="ec-btn ec-btn-primary" onClick={() => startLinkAccount().catch((e) => setMsg(e.message))}>
          <Link2 size={15} /> Adicionar conta Google
        </button>
      </div>

      {msg && <div className="ec-card" style={{ marginBottom: 12 }}><p className="ec-field-hint">{msg}</p></div>}

      {connections.length === 0 ? (
        <div className="ec-empty">
          <Building2 size={26} />
          <p>Nenhuma conta Google vinculada. Clique em <strong>Adicionar conta Google</strong>.</p>
        </div>
      ) : (
        connections.map((c) => {
          const sections = mccSections(c);
          const accountCount = sections.reduce((n, s) => n + s.accounts.length, 0);
          return (
            <div key={c.id} className="ec-card ec-accounts-tree" style={{ marginBottom: 12 }}>
              <div className="ec-card-title-row">
                <div>
                  <div className="ec-card-title">{c.googleEmail || 'Conta Google'}</div>
                  <p className="ec-field-hint">
                    {sections.length} MCC(s) · {accountCount} conta(s) cliente · {linkedCountFor(c.id)} campanha(s) vinculada(s)
                  </p>
                </div>
                <div className="ec-row-gap">
                  <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={() => sync(c.id)} disabled={busy[c.id]}>
                    {busy[c.id] ? <Loader2 size={13} className="ec-spin" /> : <RefreshCw size={13} />} Atualizar contas
                  </button>
                  <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs ec-danger" onClick={() => remove(c.id, c.googleEmail)}>
                    <Trash2 size={13} /> Remover
                  </button>
                </div>
              </div>

              {sections.length === 0 ? (
                <p className="ec-field-hint" style={{ marginTop: 10 }}>Nenhuma MCC encontrada. Clique em <strong>Atualizar contas</strong>.</p>
              ) : (
                <div className="ec-tree" style={{ marginTop: 12 }}>
                  {sections.map((mcc) => {
                    const mccKey = `${c.id}:${mcc.mccId}`;
                    const mccOpen = openMccs.has(mccKey);
                    return (
                      <div key={mccKey} className="ec-tree-block">
                        <button
                          type="button"
                          className="ec-tree-row ec-tree-row-mcc"
                          onClick={() => setOpenMccs((s) => toggleKey(s, mccKey))}
                          aria-expanded={mccOpen}
                        >
                          <ChevronRight size={14} className={`ec-tree-chevron ${mccOpen ? 'is-open' : ''}`} />
                          <span className="ec-tree-label">MCC</span>
                          <strong>{mcc.name}</strong>
                          <span className="ec-tree-meta mono">ID {mcc.mccId}</span>
                          {mcc.currency && <span className="ec-tree-meta mono">{mcc.currency}</span>}
                          <span className="ec-tree-meta">{mcc.accounts.length} conta(s)</span>
                        </button>

                        {mccOpen && (
                          <div className="ec-tree-children">
                            {mcc.accounts.length === 0 ? (
                              <p className="ec-field-hint ec-tree-empty">Nenhuma conta cliente nesta MCC.</p>
                            ) : (
                              mcc.accounts.map((acc) => {
                                const accMccId = mcc.mccId === '_standalone' ? acc.customerId : mcc.mccId;
                                const accKey = `${c.id}:${accMccId}:${acc.customerId}`;
                                const accOpen = openAccounts.has(accKey);
                                const linked = campaignsForAccount(campaignList, c.id, accMccId, acc.customerId);
                                const campaignRows = mergeCampaignRows(acc.campaigns, linked);
                                return (
                                  <div key={accKey} className="ec-tree-block">
                                    <button
                                      type="button"
                                      className="ec-tree-row ec-tree-row-account"
                                      onClick={() => setOpenAccounts((s) => toggleKey(s, accKey))}
                                      aria-expanded={accOpen}
                                    >
                                      <ChevronRight size={14} className={`ec-tree-chevron ${accOpen ? 'is-open' : ''}`} />
                                      <span className="ec-tree-label">Conta</span>
                                      <strong>{acc.name || 'Sem nome'}</strong>
                                      <span className="ec-tree-meta mono">ID {acc.customerId}</span>
                                      <span className="ec-tree-meta mono">{acc.currency}</span>
                                      {acc.status && <span className="ec-tree-meta">{acc.status}</span>}
                                      <span className="ec-tree-meta">{linked.length} campanha(s)</span>
                                    </button>

                                    {accOpen && (
                                      <div className="ec-tree-children ec-tree-products">
                                        {campaignRows.length === 0 ? (
                                          <p className="ec-field-hint ec-tree-empty">Nenhuma campanha encontrada nesta conta.</p>
                                        ) : (
                                          campaignRows.map(({ discovered, campaign }) => (
                                            <div key={discovered?.id || campaign.id} className="ec-tree-row ec-tree-row-campaign">
                                              <Megaphone size={13} />
                                              <span>{discovered?.name || campaign?.name || 'Sem nome'}</span>
                                              {discovered?.id && <span className="ec-tree-meta mono">ID {discovered.id}</span>}
                                              {campaign ? (
                                                <span className={`ec-status-tag ${campaign.status}`}>{campaign.status}</span>
                                              ) : (
                                                <span className="ec-tree-meta">ainda não vinculada</span>
                                              )}
                                            </div>
                                          ))
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
