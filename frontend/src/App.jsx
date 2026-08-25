import { useMemo, useState, lazy, Suspense, useEffect } from 'react';
import {
  Package, LayoutDashboard,
  Rocket, Loader2, Plug, LogOut,
} from 'lucide-react';
import { fmtMoney, fmtPct } from './format';
import { toDisplayValue } from './currency';
import { grandTotals } from './metrics';
import { useAppData } from './hooks/useAppData';
import { useAuth } from './hooks/useAuth';
import LoginView from './views/LoginView.jsx';
import CampaignsView from './views/CampaignsView.jsx';
import AccountsView from './views/AccountsView.jsx';
import UserAvatar from './components/UserAvatar.jsx';

const DashboardView = lazy(() => import('./views/DashboardView.jsx'));

const MAIN_TABS = [
  { key: 'criacao', label: 'Campanhas', icon: Package },
  { key: 'googleads', label: 'Google Ads', icon: Plug },
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
];

function resolveNavFromUrl(tabParam) {
  const map = {
    criacao: 'criacao',
    produtos: 'criacao',
    googleads: 'googleads',
    contas: 'googleads',
    dashboard: 'dashboard',
  };
  return map[tabParam] || null;
}

export default function App() {
  const {
    user, connections, loading: authLoading, error: authError, notice: authNotice, dismissNotice,
    refresh: refreshAuth, logout,
  } = useAuth();
  const { data, setData, commit, loading: dataLoading } = useAppData();
  const [section, setSection] = useState('criacao');
  const [focusCampaignId, setFocusCampaignId] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sectionParam = params.get('section');
    const urlTab = params.get('tab');

    if (sectionParam && MAIN_TABS.some((t) => t.key === sectionParam)) {
      setSection(sectionParam);
    } else if (urlTab) {
      const resolved = resolveNavFromUrl(urlTab);
      if (resolved) setSection(resolved);
    }

    if (params.get('link') === 'success') {
      setSection('googleads');
      params.delete('link');
      params.delete('tab');
      params.delete('section');
      params.delete('sub');
      window.history.replaceState({}, '', window.location.pathname + (params.toString() ? `?${params}` : ''));
      refreshAuth();
    }
  }, [refreshAuth]);

  const grand = useMemo(() => {
    const { cost, revenue, profit } = grandTotals(data.campaigns);
    return { cost, revenue, profit, roi: cost > 0 ? profit / cost : null };
  }, [data.campaigns]);

  const dashCur = data.settings.dashCurrency || 'US$';
  const tickerMoney = (v) => fmtMoney(toDisplayValue(v, dashCur, data.settings.usdRate), dashCur);

  const openCampaignHistory = (campaignId) => {
    setSection('criacao');
    setFocusCampaignId(campaignId);
  };

  if (authLoading || (user && dataLoading)) {
    return (
      <div className="ec-root ec-loading">
        <Loader2 className="ec-spin" size={22} />
        <span>Carregando…</span>
      </div>
    );
  }

  if (!user) {
    return <LoginView error={authError || authNotice} />;
  }

  return (
    <div className="ec-root">
      <header className="ec-header">
        <div className="ec-header-top">
          <div className="ec-brand"><Rocket size={16} /><span>Affiliate Controller</span></div>
          <nav className="ec-tabs" aria-label="Menu principal">
            <button
              type="button"
              className={`ec-tab ${section === 'criacao' ? 'is-active' : ''}`}
              onClick={() => { setSection('criacao'); setFocusCampaignId(null); }}
            >
              <Package size={14} /><span>Campanhas</span>
            </button>
            <button
              type="button"
              className={`ec-tab ${section === 'googleads' ? 'is-active' : ''}`}
              onClick={() => setSection('googleads')}
            >
              <Plug size={14} /><span>Google Ads</span>
            </button>
            <button
              type="button"
              className={`ec-tab ${section === 'dashboard' ? 'is-active' : ''}`}
              onClick={() => setSection('dashboard')}
            >
              <LayoutDashboard size={14} /><span>Dashboard</span>
            </button>
          </nav>
          <div className="ec-backup-group">
            <span className="ec-user-chip" title={user.email}>
              <UserAvatar user={user} />
              <span className="ec-user-email">{user.name || user.email}</span>
            </span>
            <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={logout} title="Sair">
              <LogOut size={12} /><span>Sair</span>
            </button>
          </div>
        </div>

        <div className="ec-ticker">
          <div className="ec-ticker-item"><span>Investido</span><strong className="loss">{tickerMoney(grand.cost)}</strong></div>
          <div className="ec-ticker-divider" />
          <div className="ec-ticker-item"><span>Faturado</span><strong className="profit">{tickerMoney(grand.revenue)}</strong></div>
          <div className="ec-ticker-divider" />
          <div className="ec-ticker-item"><span>Resultado</span><strong className={grand.profit >= 0 ? 'profit' : 'loss'}>{tickerMoney(grand.profit)}</strong></div>
          <div className="ec-ticker-divider" />
          <div className="ec-ticker-item"><span>ROI</span><strong className={grand.roi >= 0 ? 'profit' : 'loss'}>{fmtPct(grand.roi)}</strong></div>
        </div>
      </header>

      <main className="ec-main">
        {authNotice && (
          <div className="ec-card" style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <p className="ec-field-hint" style={{ color: 'var(--loss)' }}>{authNotice}</p>
            <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={dismissNotice}>Fechar</button>
          </div>
        )}
        {section === 'criacao' && (
          <CampaignsView
            data={data}
            campaigns={data.campaigns}
            setData={setData}
            commit={commit}
            connections={connections}
            onRefreshConnections={refreshAuth}
            historyId={focusCampaignId}
            setHistoryId={setFocusCampaignId}
          />
        )}
        {section === 'googleads' && (
          <AccountsView connections={connections} campaigns={data.campaigns} setData={setData} commit={commit} onRefresh={refreshAuth} />
        )}
        {section === 'dashboard' && (
          <Suspense fallback={<div className="ec-empty"><Loader2 className="ec-spin" size={22} /><p>Carregando dashboard…</p></div>}>
            <DashboardView data={data} setData={setData} onOpenCampaignHistory={openCampaignHistory} />
          </Suspense>
        )}
      </main>
    </div>
  );
}
