import { useMemo, useState } from 'react';
import {
  ChevronDown, ChevronRight, Network, Building2, Megaphone, Mail, ShieldCheck, Pencil, Check, X,
} from 'lucide-react';
import { removeIgnoredCampaigns, isAccountActive } from '../googleAdsSync';
import { parseCampaignName } from './ProductsView.jsx';

/**
 * E-mails de cada MCC (quem administra a MCC e em qual e-mail as contas dela
 * foram criadas). Valores iniciais; podem ser editados na própria aba e ficam
 * salvos em settings.contingency.
 */
const DEFAULT_CONTINGENCY = {
  MCC1: { manager: 'mcc1-manager@example.com', accountsEmail: 'mcc1-accounts@example.com' },
  MCC2: { manager: 'mcc2-manager@example.com', accountsEmail: 'mcc2-accounts@example.com' },
  MCC3: { manager: 'mcc3@example.com', accountsEmail: 'mcc3@example.com' },
};

const fmtCustomerId = (id) => {
  const d = String(id || '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d;
};
const byName = (a, b) => a.localeCompare(b, 'pt-BR', { numeric: true });

/**
 * Monta a árvore MCC -> contas -> campanhas ativas a partir das conexões do
 * Google Ads (que trazem também contas ainda sem campanha) e das campanhas
 * salvas (que trazem contas que esta sessão não enxerga, ex.: suspensas e
 * desvinculadas, ou vistas por outro login). MCCs são agrupadas pelo nome.
 */
export function buildTree(campaigns, connections) {
  const mccs = new Map();
  const accountMcc = new Map(); // customerId -> nome da MCC (entrada "dentro da MCC" tem prioridade)
  const ensureMcc = (name) => {
    if (!mccs.has(name)) mccs.set(name, { name, connectionEmail: '', accounts: new Map() });
    return mccs.get(name);
  };
  const addAccount = (mccName, acc, underMcc) => {
    const prev = accountMcc.get(acc.customerId);
    if (prev && (prev.underMcc || !underMcc)) {
      // Já conhecida: só completa o que faltar.
      const known = mccs.get(prev.mcc).accounts.get(acc.customerId);
      if (!known.name && acc.name) known.name = acc.name;
      if (!known.status && acc.status) known.status = acc.status;
      return;
    }
    if (prev) mccs.get(prev.mcc).accounts.delete(acc.customerId);
    accountMcc.set(acc.customerId, { mcc: mccName, underMcc });
    ensureMcc(mccName).accounts.set(acc.customerId, {
      customerId: acc.customerId, name: acc.name || '', status: acc.status || '', campaigns: [],
    });
  };

  (connections || []).forEach((conn) => {
    const list = conn.mccs || [];
    const nameOf = (id) => list.find((m) => m.mccId === id)?.name || `MCC ${id}`;
    Object.entries(conn.accountsByMcc || {}).forEach(([key, accts]) => {
      const underMcc = key !== '_standalone';
      const mccName = underMcc ? nameOf(key) : (list.length === 1 ? nameOf(list[0].mccId) : 'Contas sem MCC');
      if (underMcc && (accts || []).length) ensureMcc(mccName).connectionEmail = conn.googleEmail || '';
      (accts || []).forEach((a) => addAccount(mccName, a, underMcc));
    });
  });

  removeIgnoredCampaigns(campaigns).forEach((c) => {
    const customerId = c.googleAdsLink?.customerId || c.googleAdsCustomerId;
    if (!customerId) return;
    if (!accountMcc.has(customerId)) {
      addAccount(c.mccName || 'Contas sem MCC', { customerId, name: c.accountName, status: c.accountStatus }, false);
    }
    const acc = mccs.get(accountMcc.get(customerId).mcc).accounts.get(customerId);
    if (!acc.name && c.accountName) acc.name = c.accountName;
    if (c.accountStatus && c.accountStatus !== 'ENABLED') acc.status = c.accountStatus;
    if (c.status === 'ativo' && isAccountActive(c)) acc.campaigns.push(c);
  });

  return Array.from(mccs.values())
    .map((m) => {
      const accounts = Array.from(m.accounts.values())
        .map((a) => ({
          ...a,
          name: a.name || `Conta ${fmtCustomerId(a.customerId)}`,
          active: !a.status || a.status === 'ENABLED',
          campaigns: a.campaigns
            .map((c) => ({ ...parseCampaignName(c.googleAdsLink?.campaignName || c.name), id: c.id, fullName: c.name }))
            .sort((x, y) => byName(x.product, y.product)),
        }))
        .sort((x, y) => byName(x.name, y.name));
      return {
        ...m,
        accounts,
        activeAccounts: accounts.filter((a) => a.active).length,
        activeCampaigns: accounts.reduce((s, a) => s + a.campaigns.length, 0),
      };
    })
    .sort((a, b) => byName(a.name, b.name));
}

/**
 * Aba "Contingência": estrutura MCC -> contas -> campanhas ativas, com o e-mail
 * que administra cada MCC e o e-mail em que as contas dela foram criadas.
 */
export default function ContingencyView({ data, commit, connections, onOpenCampaignHistory }) {
  const [openMcc, setOpenMcc] = useState(() => new Set());
  const [openAcc, setOpenAcc] = useState(() => new Set());
  const [editing, setEditing] = useState(null); // { mcc, manager, accountsEmail }
  const [saveError, setSaveError] = useState('');

  const tree = useMemo(() => buildTree(data.campaigns, connections), [data.campaigns, connections]);
  const saved = data.settings.contingency || {};
  const emailsOf = (m) => ({
    manager: saved[m.name]?.manager ?? DEFAULT_CONTINGENCY[m.name]?.manager ?? m.connectionEmail ?? '',
    accountsEmail: saved[m.name]?.accountsEmail ?? DEFAULT_CONTINGENCY[m.name]?.accountsEmail ?? '',
  });

  const toggle = (setter) => (key) => setter((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const toggleMcc = toggle(setOpenMcc);
  const toggleAcc = toggle(setOpenAcc);
  const allOpen = tree.length > 0 && tree.every((m) => openMcc.has(m.name));

  const saveEmails = async () => {
    const { mcc, manager, accountsEmail } = editing;
    setSaveError('');
    try {
      await commit((d) => ({
        ...d,
        settings: {
          ...d.settings,
          contingency: { ...(d.settings.contingency || {}), [mcc]: { manager: manager.trim(), accountsEmail: accountsEmail.trim() } },
        },
      }));
      setEditing(null);
    } catch (e) {
      setSaveError(e.message || 'Não foi possível salvar.');
    }
  };

  return (
    <div className="ec-view">
      <div className="ec-view-head">
        <div>
          <h2>Contingência</h2>
          <p className="ec-view-sub">
            Estrutura das MCCs: quem administra cada uma, em qual e-mail as contas foram criadas e as campanhas
            ativas de cada conta. Clique numa MCC para ver as contas e numa conta para ver as campanhas.
          </p>
        </div>
        {tree.length > 0 && (
          <div className="ec-row-gap">
            <button
              type="button"
              className="ec-btn ec-btn-ghost ec-btn-xs"
              onClick={() => { setOpenMcc(allOpen ? new Set() : new Set(tree.map((m) => m.name))); if (allOpen) setOpenAcc(new Set()); }}
            >
              {allOpen ? 'Recolher tudo' : 'Expandir MCCs'}
            </button>
          </div>
        )}
      </div>

      {tree.length === 0 ? (
        <div className="ec-empty">
          <Network size={26} />
          <p>Nenhuma MCC encontrada. Conecte as contas em <strong>Google Ads → Contas</strong>.</p>
        </div>
      ) : (
        <div className="ec-tree">
          {tree.map((m) => {
            const isOpen = openMcc.has(m.name);
            const emails = emailsOf(m);
            const isEditing = editing?.mcc === m.name;
            return (
              <div key={m.name} className={`ec-tree-mcc ${isOpen ? 'is-open' : ''}`}>
                <div className="ec-tree-mcc-head">
                  <button type="button" className="ec-tree-toggle" onClick={() => toggleMcc(m.name)} aria-expanded={isOpen}>
                    <span className="ec-daily-chevron">{isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</span>
                    <span className="ec-tree-icon mcc"><Network size={18} /></span>
                    <span className="ec-tree-title">
                      <strong>{m.name}</strong>
                      <span>
                        {m.accounts.length} conta(s) · {m.activeAccounts} ativa(s)
                        {m.accounts.length - m.activeAccounts > 0 && ` · ${m.accounts.length - m.activeAccounts} suspensa(s)`}
                        {' · '}{m.activeCampaigns} campanha(s) ativa(s)
                      </span>
                    </span>
                  </button>

                  {isEditing ? (
                    <div className="ec-tree-emails is-editing">
                      <label className="ec-tree-email-edit">
                        <span>Administrada por</span>
                        <input className="ec-input" value={editing.manager} onChange={(e) => setEditing({ ...editing, manager: e.target.value })} />
                      </label>
                      <label className="ec-tree-email-edit">
                        <span>Contas criadas no e-mail</span>
                        <input className="ec-input" value={editing.accountsEmail} onChange={(e) => setEditing({ ...editing, accountsEmail: e.target.value })} />
                      </label>
                      <div className="ec-row-gap">
                        <button type="button" className="ec-btn ec-btn-primary ec-btn-xs" onClick={saveEmails}><Check size={12} /> Salvar</button>
                        <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={() => { setEditing(null); setSaveError(''); }}><X size={12} /> Cancelar</button>
                      </div>
                      {saveError && <p className="ec-field-hint" style={{ color: 'var(--loss)' }}>{saveError}</p>}
                    </div>
                  ) : (
                    <div className="ec-tree-emails">
                      <div className="ec-tree-email" title="E-mail que administra a MCC">
                        <ShieldCheck size={14} />
                        <span><small>Administrada por</small>{emails.manager || '—'}</span>
                      </div>
                      <div className="ec-tree-email accounts" title="E-mail em que as contas desta MCC foram criadas">
                        <Mail size={14} />
                        <span><small>Contas criadas no e-mail</small>{emails.accountsEmail || '—'}</span>
                      </div>
                      <button
                        type="button"
                        className="ec-btn ec-btn-ghost ec-btn-xs"
                        title="Editar e-mails desta MCC"
                        onClick={() => setEditing({ mcc: m.name, ...emails })}
                      >
                        <Pencil size={12} />
                      </button>
                    </div>
                  )}
                </div>

                {isOpen && (
                  <div className="ec-tree-children">
                    {m.accounts.length === 0 && <p className="ec-field-hint">Nenhuma conta nesta MCC.</p>}
                    {m.accounts.map((a) => {
                      const accKey = `${m.name}:${a.customerId}`;
                      const accOpen = openAcc.has(accKey);
                      return (
                        <div key={a.customerId} className={`ec-tree-account ${a.active ? '' : 'is-suspended'}`}>
                          <button type="button" className="ec-tree-toggle" onClick={() => toggleAcc(accKey)} aria-expanded={accOpen}>
                            <span className="ec-daily-chevron">{accOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
                            <span className="ec-tree-icon account"><Building2 size={16} /></span>
                            <span className="ec-tree-title">
                              <strong>{a.name}</strong>
                              <span className="mono">{fmtCustomerId(a.customerId)}</span>
                            </span>
                            <span className="ec-tree-account-meta">
                              <span className={`ec-status-tag ${a.active ? 'ativo' : 'pausado'}`}>{a.active ? 'Ativa' : 'Suspensa'}</span>
                              <span className="ec-field-hint">{a.campaigns.length} campanha(s) ativa(s)</span>
                            </span>
                          </button>
                          {accOpen && (
                            <div className="ec-tree-children ec-tree-campaigns">
                              {a.campaigns.length === 0 ? (
                                <p className="ec-field-hint">
                                  {a.active ? 'Nenhuma campanha ativa nesta conta.' : 'Conta suspensa: nenhuma campanha rodando.'}
                                </p>
                              ) : a.campaigns.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  className="ec-tree-campaign"
                                  onClick={() => onOpenCampaignHistory?.(c.id)}
                                  title={`${c.fullName}\nClique para abrir o histórico`}
                                >
                                  <Megaphone size={13} />
                                  <span className="ec-tree-campaign-name">{c.product}</span>
                                  <span className="ec-tree-campaign-platform">{c.platform || '—'}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
