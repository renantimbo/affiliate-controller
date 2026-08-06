/**
 * Campo de formulário rotulado, com dica opcional abaixo do controle.
 */
export default function Field({ label, hint, children }) {
  return (
    <label className="ec-field">
      <span className="ec-field-label">{label}</span>
      {children}
      {hint && <span className="ec-field-hint">{hint}</span>}
    </label>
  );
}
