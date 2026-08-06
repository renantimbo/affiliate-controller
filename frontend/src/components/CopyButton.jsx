import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * Botão que copia um texto para a área de transferência e mostra um feedback
 * temporário de "Copiado". Usa a Clipboard API com fallback via execCommand.
 */
export default function CopyButton({ getText, label = 'Copiar' }) {
  const [copied, setCopied] = useState(false);

  const onClick = async (e) => {
    e.stopPropagation();
    const text = getText();
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (e2) { /* sem clipboard disponível */ }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1100);
  };

  return (
    <button className={`ec-btn ec-btn-ghost ec-btn-xs ${copied ? 'is-copied' : ''}`} onClick={onClick}>
      {copied ? <Check size={12} /> : <Copy size={12} />}
      <span>{copied ? 'Copiado' : label}</span>
    </button>
  );
}
