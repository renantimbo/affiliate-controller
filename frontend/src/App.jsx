import { useMemo, useState, lazy, Suspense, useEffect, useRef } from 'react';
import {
  Package, LayoutDashboard,
  Rocket, Loader2, Plug, LogOut, CalendarDays, Boxes, Network,
} from 'lucide-react';
import { fmtMoney, fmtPct, fmtNum, MONTHS } from './format';
import { toDisplayValue, campaignsInBRL, foreignCurrencies, fetchRatesToBRL } from './currency';
import { periodTotals, currentMonthKey, rowCost, rowRevenue } from './metrics';
import { removeIgnoredCampaigns, isoLocalDate } from './googleAdsSync';
import { useAppData } from './hooks/useAppData';
import { useAuth } from './hooks/useAuth';
import LoginView from './views/LoginView.jsx';
import CampaignsView from './views/CampaignsView.jsx';
import AccountsView from './views/AccountsView.jsx';
import UserAvatar from './components/UserAvatar.jsx';

const DashboardView = lazy(() => import('./views/DashboardView.jsx'));
const DailyView = lazy(() => import('./views/DailyView.jsx'));
const ProductsView = lazy(() => import('./views/ProductsView.jsx'));
const ContingencyView = lazy(() => import('./views/ContingencyView.jsx'));

const MAIN_TABS = [
  { key: 'criacao', label: 'Campanhas', icon: Package },
  { key: 'diario', label: 'Diário', icon: CalendarDays },
  { key: 'produtos', label: 'Produtos', icon: Boxes },
  { key: 'contingencia', label: 'Contingência', icon: Network },
  { key: 'googleads', label: 'Google Ads', icon: Plug },
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
];

/** Aba e campanha (histórico aberto) indicadas na URL atual. */
function navFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const sectionParam = params.get('section');
  const section = sectionParam && MAIN_TABS.some((t) => t.key === sectionParam)
    ? sectionParam
    : resolveNavFromUrl(params.get('tab')) || 'criacao';
  return { section, campaign: section === 'criacao' ? params.get('campaign') || null : null };
}

function resolveNavFromUrl(tabParam) {
  const map = {
    criacao: 'criacao',
    produtos: 'produtos',
    contingencia: 'contingencia',
    googleads: 'googleads',
    contas: 'googleads',
    dashboard: 'dashboard',
    diario: 'diario',
  };
  return map[tabParam] || null;
}

export default function App() {
  const {
    user, connections, loading: authLoading, error: authError, notice: authNotice, dismissNotice,
    refresh: refreshAuth, logout,
  } = useAuth();
  const {
    data, setData, commit, loading: dataLoading, loadError: dataLoadError, reload: reloadData,
    notice: dataNotice, dismissNotice: dismissDataNotice,
  } = useAppData(!!user);
  const [section, setSection] = useState(() => navFromUrl().section);
  const [focusCampaignId, setFocusCampaignId] = useState(() => navFromUrl().campaign);

  // Botão "Voltar"/"Avançar" do navegador: cada troca de aba (e a abertura do
  // histórico de uma campanha) vira uma entrada no histórico do navegador, com a
  // aba na URL (?section=...&campaign=...). Antes nada entrava no histórico e o
  // "Voltar" saía do app, caindo na página de login do Google.
  const fromPopRef = useRef(false);
  const navRef = useRef({ section, campaign: focusCampaignId });
  navRef.current = { section, campaign: section === 'criacao' ? focusCampaignId : null };
  const firstNavRef = useRef(true);
  useEffect(() => {
    const onPop = () => {
      const nav = navFromUrl();
      // Só marca como "veio do Voltar" se algo muda (senão o efeito abaixo nem roda
      // e a marca sobraria para a próxima navegação, que viraria replace).
      if (nav.section !== navRef.current.section || nav.campaign !== navRef.current.campaign) {
        fromPopRef.current = true;
      }
      setSection(nav.section);
      setFocusCampaignId(nav.campaign);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    const current = new URLSearchParams(window.location.search);
    const first = firstNavRef.current;
    const fromPop = fromPopRef.current;
    firstNavRef.current = false;
    fromPopRef.current = false;
    // Na primeira vez mantém outros parâmetros da URL (ex.: retorno do Google).
    const next = first ? new URLSearchParams(current) : new URLSearchParams();
    next.set('section', section);
    if (section === 'criacao' && focusCampaignId) next.set('campaign', focusCampaignId);
    else next.delete('campaign');
    if (next.toString() === current.toString()) return;
    const url = `${window.location.pathname}?${next}`;
    if (first || fromPop) window.history.replaceState({}, '', url);
    else window.history.pushState({}, '', url);
  }, [section, focusCampaignId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('link') === 'success') {
      setSection('googleads');
      params.delete('link');
      params.delete('tab');
      params.delete('sub');
      window.history.replaceState({}, '', window.location.pathname + (params.toString() ? `?${params}` : ''));
      refreshAuth();
    }
  }, [refreshAuth]);

  // Mesmo recorte do Dashboard: campanhas "aquecimento" não entram nos totais.
  // Valores convertidos para reais antes de somar (contas em outra moeda).
  const { campaigns: tickerCampaigns, missing: missingRates } = useMemo(
    () => campaignsInBRL(removeIgnoredCampaigns(data.campaigns), data.settings),
    [data.campaigns, data.settings],
  );

  // Cotação das moedas estrangeiras usadas pelas campanhas: busca ao abrir o app
  // quando falta alguma ou a última busca tem mais de 12 horas.
  const foreignKey = foreignCurrencies(data.campaigns).join(',');
  useEffect(() => {
    if (!foreignKey) return;
    const codes = foreignKey.split(',');
    const { fxRates = {}, fxRatesAt = 0 } = data.settings;
    const stale = Date.now() - fxRatesAt > 12 * 3600 * 1000;
    if (!stale && codes.every((c) => fxRates[c] > 0)) return;
    fetchRatesToBRL(codes).then((rates) => {
      if (!Object.keys(rates).length) return;
      setData((d) => ({
        ...d,
        settings: {
          ...d.settings,
          fxRates: { ...(d.settings.fxRates || {}), ...rates },
          fxRatesAt: Date.now(),
          ...(rates.USD ? { usdRate: rates.USD } : {}),
        },
      }));
    }).catch(() => { /* tenta de novo na próxima abertura */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foreignKey]);

  // Ano, mês e dia correntes no fuso local (as chaves mudam sozinhas na virada).
  const todayKey = isoLocalDate(new Date());
  const yearKey = todayKey.slice(0, 4);
  const monthKey = currentMonthKey();
  const monthLabel = `${MONTHS[Number(monthKey.slice(5, 7)) - 1]}/${monthKey.slice(2, 4)}`;
  // Visão geral desde o início da operação: soma todo o histórico, e o rótulo
  // mostra o mês do primeiro dia com gasto ou venda.
  const allTime = useMemo(() => periodTotals(tickerCampaigns, ''), [tickerCampaigns]);
  const firstActiveDate = useMemo(() => {
    let first = null;
    tickerCampaigns.forEach((c) => (c.history || []).forEach((r) => {
      if (r.date && (rowCost(r) > 0 || rowRevenue(r) > 0) && (!first || r.date < first)) first = r.date;
    }));
    return first;
  }, [tickerCampaigns]);
  const allTimeLabel = firstActiveDate
    ? `Desde o início · ${MONTHS[Number(firstActiveDate.slice(5, 7)) - 1]}/${firstActiveDate.slice(2, 4)}`
    : 'Desde o início';
  const year = useMemo(() => periodTotals(tickerCampaigns, yearKey), [tickerCampaigns, yearKey]);
  const month = useMemo(() => periodTotals(tickerCampaigns, monthKey), [tickerCampaigns, monthKey]);
  const today = useMemo(() => periodTotals(tickerCampaigns, todayKey), [tickerCampaigns, todayKey]);
  const activeCount = useMemo(() => tickerCampaigns.filter((c) => c.status === 'ativo').length, [tickerCampaigns]);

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

  // Sem os dados carregados nada pode ser exibido nem salvo (salvar um estado
  // vazio por cima apagaria tudo), então a única saída é tentar de novo.
  if (dataLoadError) {
    return (
      <div className="ec-root ec-loading" style={{ flexDirection: 'column', gap: 12 }}>
        <span>Não foi possível carregar os dados: {dataLoadError}</span>
        <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={reloadData}>Tentar de novo</button>
      </div>
    );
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
              className={`ec-tab ${section === 'diario' ? 'is-active' : ''}`}
              onClick={() => setSection('diario')}
            >
              <CalendarDays size={14} /><span>Diário</span>
            </button>
            <button
              type="button"
              className={`ec-tab ${section === 'produtos' ? 'is-active' : ''}`}
              onClick={() => setSection('produtos')}
            >
              <Boxes size={14} /><span>Produtos</span>
            </button>
            <button
              type="button"
              className={`ec-tab ${section === 'contingencia' ? 'is-active' : ''}`}
              onClick={() => setSection('contingencia')}
            >
              <Network size={14} /><span>Contingência</span>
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
          <TickerGroup label={allTimeLabel} totals={allTime} money={tickerMoney} />
          <div className="ec-ticker-sep" />
          <TickerGroup label={`Ano atual · ${yearKey}`} totals={year} money={tickerMoney} />
          <div className="ec-ticker-sep" />
          <TickerGroup label={`Mês atual · ${monthLabel}`} totals={month} money={tickerMoney} />
          <div className="ec-ticker-sep" />
          <div className="ec-ticker-group">
            <span className="ec-ticker-group-label">Hoje · {todayKey.slice(8, 10)}/{todayKey.slice(5, 7)}</span>
            <div className="ec-ticker-group-items">
              <div className="ec-ticker-item"><span>Cliques</span><strong>{fmtNum(today.clicks)}</strong></div>
              <div className="ec-ticker-divider" />
              <div className="ec-ticker-item"><span>Impressões</span><strong>{fmtNum(today.impressions)}</strong></div>
            </div>
          </div>
          <div className="ec-ticker-sep" />
          <div className="ec-ticker-group">
            <span className="ec-ticker-group-label">Campanhas</span>
            <div className="ec-ticker-group-items">
              <div className="ec-ticker-item"><span>Ativas</span><strong className="profit">{fmtNum(activeCount)}</strong></div>
            </div>
          </div>
        </div>
      </header>

      <main className="ec-main">
        {authNotice && (
          <div className="ec-card" style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <p className="ec-field-hint" style={{ color: 'var(--loss)' }}>{authNotice}</p>
            <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={dismissNotice}>Fechar</button>
          </div>
        )}
        {missingRates.length > 0 && (
          <div className="ec-card" style={{ marginBottom: 12 }}>
            <p className="ec-field-hint" style={{ color: 'var(--loss)' }}>
              Sem cotação para {missingRates.join(', ')}: os valores dessas campanhas estão somados sem conversão
              para reais. Recarregue a página para tentar buscar a cotação de novo.
            </p>
          </div>
        )}
        {dataNotice && (
          <div className="ec-card" style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <p className="ec-field-hint" style={{ color: 'var(--loss)' }}>{dataNotice}</p>
            <button type="button" className="ec-btn ec-btn-ghost ec-btn-xs" onClick={dismissDataNotice}>Fechar</button>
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
        {section === 'produtos' && (
          <Suspense fallback={<div className="ec-empty"><Loader2 className="ec-spin" size={22} /><p>Carregando produtos…</p></div>}>
            <ProductsView campaigns={data.campaigns} connections={connections} />
          </Suspense>
        )}
        {section === 'contingencia' && (
          <Suspense fallback={<div className="ec-empty"><Loader2 className="ec-spin" size={22} /><p>Carregando contingência…</p></div>}>
            <ContingencyView data={data} commit={commit} connections={connections} onOpenCampaignHistory={openCampaignHistory} />
          </Suspense>
        )}
        {section === 'diario' && (
          <Suspense fallback={<div className="ec-empty"><Loader2 className="ec-spin" size={22} /><p>Carregando diário…</p></div>}>
            <DailyView data={data} onOpenCampaignHistory={openCampaignHistory} />
          </Suspense>
        )}
      </main>
    </div>
  );
}

function TickerGroup({ label, totals, money }) {
  return (
    <div className="ec-ticker-group">
      <span className="ec-ticker-group-label">{label}</span>
      <div className="ec-ticker-group-items">
        <div className="ec-ticker-item"><span>Investido</span><strong className="loss">{money(totals.cost)}</strong></div>
        <div className="ec-ticker-divider" />
        <div className="ec-ticker-item"><span>Faturado</span><strong className="profit">{money(totals.revenue)}</strong></div>
        <div className="ec-ticker-divider" />
        <div className="ec-ticker-item"><span>Resultado</span><strong className={totals.profit >= 0 ? 'profit' : 'loss'}>{money(totals.profit)}</strong></div>
        <div className="ec-ticker-divider" />
        <div className="ec-ticker-item"><span>ROI</span><strong className={totals.roi >= 0 ? 'profit' : 'loss'}>{fmtPct(totals.roi)}</strong></div>
      </div>
    </div>
  );
}
