/**
 * Indicador de contagem de caracteres (atual/limite), colorido conforme a
 * proximidade do limite: ok, atenção (perto) ou estourado.
 */
export default function CharBadge({ len, limit }) {
  const over = len > limit;
  const close = !over && len >= limit - 4;
  return (
    <span className={`ec-char-badge ${over ? 'bad' : close ? 'warn' : 'ok'}`}>{len}/{limit}</span>
  );
}
