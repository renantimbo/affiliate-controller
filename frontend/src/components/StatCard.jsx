/**
 * Cartão de indicador (ícone + rótulo + valor), com tom de cor opcional
 * (profit/loss/neutral).
 */
export default function StatCard({ icon: Icon, label, value, tone }) {
  return (
    <div className={`ec-stat ec-stat-${tone || 'neutral'}`}>
      <div className="ec-stat-icon"><Icon size={15} /></div>
      <div>
        <div className="ec-stat-label">{label}</div>
        <div className="ec-stat-value">{value}</div>
      </div>
    </div>
  );
}
