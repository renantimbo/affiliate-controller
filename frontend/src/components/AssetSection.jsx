import CopyButton from './CopyButton.jsx';
import CharBadge from './CharBadge.jsx';

/**
 * Seção de ativos de copy: lista de itens com contador de caracteres e botões
 * de copiar (individual e "copiar tudo").
 */
export default function AssetSection({ title, items, limit, accent }) {
  const allText = items.join('\n');
  return (
    <div className="ec-asset-section">
      <div className="ec-asset-head">
        <h4><span className={`ec-dot ${accent}`} />{title} <span className="ec-count-pill">{items.length}</span></h4>
        <CopyButton getText={() => allText} label="Copiar tudo" />
      </div>
      <div className="ec-asset-list">
        {items.map((t, i) => (
          <div className="ec-asset-row" key={i}>
            <span className="ec-asset-text">{t}</span>
            <CharBadge len={t.length} limit={limit} />
            <CopyButton getText={() => t} label="" />
          </div>
        ))}
      </div>
    </div>
  );
}
