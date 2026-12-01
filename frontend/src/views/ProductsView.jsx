import { useMemo } from 'react';
import { Boxes } from 'lucide-react';
import { removeIgnoredCampaigns, isAccountActive } from '../googleAdsSync';

// Plataformas conhecidas, com a grafia usada na lista (o nome da campanha vem
// escrito de vários jeitos: "Maxweb", "MaxWeb", "(digistore24)"...).
const PLATFORMS = ['ClickBank', 'Digistore24', 'MaxWeb', 'BuyGoods', 'SmartADV', 'MediaScalers', 'Hotmart', 'Kiwify', 'Braip', 'Monetizze', 'Eduzz'];
const PLATFORM_BY_KEY = new Map(PLATFORMS.map((p) => [p.toLowerCase(), p]));

/**
 * Tira produto e plataforma do nome da campanha. Os nomes seguem dois padrões:
 * "Produto | Plataforma | Com. ..." e "Produto (Plataforma) - ...".
 */
export function parseCampaignName(name) {
  const raw = String(name || '').trim();
  const first = raw.split('|')[0];
  const product = first.split('(')[0].replace(/\s+-\s+.*$/, '').replace(/\s+#\d+$/, '').replace(/\s+REVIEW$/i, '').trim() || raw || 'Sem nome';
  let platform = '';
  const candidates = [
    ...Array.from(raw.matchAll(/\(([^)]+)\)/g), (m) => m[1]),
    ...raw.split('|').slice(1),
  ];
  for (const cand of candidates) {
    const found = PLATFORM_BY_KEY.get(cand.trim().toLowerCase());
    if (found) { platform = found; break; }
  }
  return { product, platform };
}

/**
 * Nome da conta e da MCC de cada customerId, olhando todas as conexões. Prefere a
 * entrada encontrada dentro de uma MCC; uma conta avulsa (ex.: suspensa e já
 * desvinculada) usa o nome da MCC da própria conexão, quando ela tem só uma.
 */
function accountIndex(connections) {
  const index = new Map();
  (connections || []).forEach((conn) => {
    const mccName = new Map((conn.mccs || []).map((m) => [m.mccId, m.name || `MCC ${m.mccId}`]));
    Object.entries(conn.accountsByMcc || {}).forEach(([key, accts]) => {
      (accts || []).forEach((a) => {
        const underMcc = key !== '_standalone';
        const prev = index.get(a.customerId);
        if (prev && (prev.underMcc || !underMcc)) return;
        const mcc = underMcc
          ? mccName.get(key) || `MCC ${key}`
          : (conn.mccs || []).length === 1 ? mccName.get(conn.mccs[0].mccId) : '';
        index.set(a.customerId, { name: a.name || `Conta ${a.customerId}`, mcc, underMcc });
      });
    });
  });
  return index;
}

/**
 * Aba "Produtos": todos os produtos agrupados por conta do Google Ads, com os
 * ativos primeiro e os inativos depois. Campanhas do mesmo produto na mesma
 * conta (ex.: "#2", "#3") viram uma linha só.
 */
export default function ProductsView({ campaigns, connections }) {
  const groups = useMemo(() => {
    const accounts = accountIndex(connections);
    const byAccount = new Map();
    removeIgnoredCampaigns(campaigns).forEach((c) => {
      const customerId = c.googleAdsLink?.customerId || c.googleAdsCustomerId || '';
      if (!byAccount.has(customerId)) {
        const acc = accounts.get(customerId);
        // Sem a conexão que enxerga a conta (ex.: outro login), usa o nome guardado na campanha.
        const label = acc?.underMcc || !c.accountName
          ? (acc ? [acc.mcc, acc.name].filter(Boolean).join(' · ') : customerId ? `Conta ${customerId}` : 'Sem conta vinculada')
          : [c.mccName || acc?.mcc, c.accountName].filter(Boolean).join(' · ');
        byAccount.set(customerId, { key: customerId || 'sem-conta', label, suspended: false, products: new Map() });
      }
      const group = byAccount.get(customerId);
      if (!isAccountActive(c)) group.suspended = true;
      const { product, platform } = parseCampaignName(c.googleAdsLink?.campaignName || c.name);
      const key = `${product.toLowerCase().replace(/\s+/g, '')}|${platform}`;
      const prev = group.products.get(key);
      // Campanha "ativa" numa conta suspensa não roda: conta como inativa.
      const active = c.status === 'ativo' && isAccountActive(c);
      if (prev) {
        prev.active = prev.active || active;
        prev.campaigns.push(c.name);
      } else {
        group.products.set(key, { key, product, platform, active, campaigns: [c.name] });
      }
    });

    return Array.from(byAccount.values())
      .map((g) => {
        const products = Array.from(g.products.values()).sort((a, b) => (
          b.active - a.active || a.product.localeCompare(b.product, 'pt-BR')
        ));
        return { ...g, products, activeCount: products.filter((p) => p.active).length };
      })
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { numeric: true }));
  }, [campaigns, connections]);

  const totalActive = groups.reduce((s, g) => s + g.activeCount, 0);
  const total = groups.reduce((s, g) => s + g.products.length, 0);

  return (
    <div className="ec-view">
      <div className="ec-view-head">
        <div>
          <h2>Produtos</h2>
          <p className="ec-view-sub">
            Produtos de cada conta do Google Ads, ativos primeiro. Nome e plataforma vêm do nome da campanha.
            {total > 0 && ` ${totalActive} ativo(s) de ${total}.`}
          </p>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="ec-empty">
          <Boxes size={26} />
          <p>Nenhum produto ainda. Eles aparecem aqui depois que as campanhas são importadas do Google Ads.</p>
        </div>
      ) : (
        groups.map((g) => (
          <div key={g.key} className="ec-card" style={{ marginBottom: 16 }}>
            <div className="ec-card-title-row">
              <div className="ec-card-title">
                {g.label}
                {g.suspended && <span className="ec-status-tag pausado" style={{ marginLeft: 8 }}>Conta suspensa</span>}
              </div>
              <span className="ec-field-hint">{g.activeCount} ativo(s) · {g.products.length - g.activeCount} inativo(s)</span>
            </div>
            <div className="ec-table-wrap">
              {/* Larguras fixas para as colunas ficarem alinhadas entre todas as contas. */}
              <table className="ec-table" style={{ tableLayout: 'fixed', width: '100%' }}>
                <colgroup><col style={{ width: '55%' }} /><col style={{ width: '25%' }} /><col style={{ width: '20%' }} /></colgroup>
                <thead><tr><th>Produto</th><th>Plataforma</th><th>Status</th></tr></thead>
                <tbody>
                  {g.products.map((p) => (
                    <tr key={p.key}>
                      <td title={p.campaigns.join('\n')}>
                        {p.product}
                        {p.campaigns.length > 1 && <span className="ec-field-hint"> ({p.campaigns.length} campanhas)</span>}
                      </td>
                      <td>{p.platform || '—'}</td>
                      <td>
                        <span className={`ec-status-tag ${p.active ? 'ativo' : 'pausado'}`}>{p.active ? 'Ativo' : 'Inativo'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
