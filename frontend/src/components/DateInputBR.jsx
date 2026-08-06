import { useEffect, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { isoToDateBR, parseDateBR, maskDateBRInput } from '../format';

/** Campo de data com exibição DD/MM/AAAA e calendário nativo (pt-BR). */
export default function DateInputBR({ value, onChange, min, max }) {
  const [text, setText] = useState(() => isoToDateBR(value));
  const pickerRef = useRef(null);

  useEffect(() => {
    setText(isoToDateBR(value));
  }, [value]);

  const clampIso = (iso) => {
    if (!iso) return null;
    if (min && iso < min) return min;
    if (max && iso > max) return max;
    return iso;
  };

  const commitIso = (iso) => {
    const next = clampIso(iso);
    if (!next) return;
    onChange(next);
    setText(isoToDateBR(next));
  };

  const handleBlur = () => {
    const iso = parseDateBR(text);
    if (iso) {
      commitIso(iso);
      return;
    }
    setText(isoToDateBR(value));
  };

  const openPicker = () => {
    const el = pickerRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') el.showPicker();
    else el.click();
  };

  return (
    <div className="ec-date-input-br">
      <input
        type="text"
        className="ec-input ec-input-date-br"
        inputMode="numeric"
        placeholder="DD/MM/AAAA"
        value={text}
        onChange={(e) => {
          const masked = maskDateBRInput(e.target.value);
          setText(masked);
          if (masked.length === 10) {
            const iso = parseDateBR(masked);
            if (iso) commitIso(iso);
          }
        }}
        onBlur={handleBlur}
        aria-label="Data"
      />
      <button
        type="button"
        className="ec-btn ec-btn-ghost ec-btn-xs ec-date-input-br-btn"
        onClick={openPicker}
        title="Abrir calendário"
        aria-label="Abrir calendário"
      >
        <CalendarDays size={14} />
      </button>
      <input
        ref={pickerRef}
        type="date"
        className="ec-date-input-br-native"
        value={value || ''}
        min={min}
        max={max}
        lang="pt-BR"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => commitIso(e.target.value)}
      />
    </div>
  );
}
