import { LogIn, Rocket } from 'lucide-react';
import { startLogin } from '../apiClient';

export default function LoginView({ error }) {
  return (
    <div className="ec-root ec-login">
      <div className="ec-login-card ec-card">
        <div className="ec-brand ec-login-brand"><Rocket size={20} /><span>Affiliate Controller</span></div>
        <h1>Bem-vindo</h1>
        <p className="ec-view-sub">
          Faça login com sua conta Google para acessar produtos, dashboard e importar dados do Google Ads.
          No primeiro login, suas MCCs e contas serão descobertas automaticamente.
        </p>
        {error && <p className="ec-field-hint" style={{ color: 'var(--loss)', marginBottom: 12 }}>{error}</p>}
        <button type="button" className="ec-btn ec-btn-primary ec-btn-block" onClick={startLogin}>
          <LogIn size={16} /> Entrar com Google
        </button>
        <p className="ec-field-hint" style={{ marginTop: 14 }}>
          Configure <code>GOOGLE_ADS_CLIENT_ID</code>, <code>GOOGLE_ADS_CLIENT_SECRET</code> e{' '}
          <code>GOOGLE_ADS_DEVELOPER_TOKEN</code> no <code>backend/.env</code>.
        </p>
      </div>
    </div>
  );
}
