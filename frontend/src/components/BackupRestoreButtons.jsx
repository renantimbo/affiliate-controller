import { useRef, useState } from 'react';
import { Download, Upload, Check } from 'lucide-react';
import { normalizeData } from '../hooks/useAppData';

export default function BackupRestoreButtons({ data, setData }) {
  const [justBackedUp, setJustBackedUp] = useState(false);
  const fileInputRef = useRef(null);

  const downloadBackup = () => {
    try {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `affiliate-controller-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setJustBackedUp(true);
      setTimeout(() => setJustBackedUp(false), 1800);
    } catch (e) {
      alert('Não foi possível gerar o backup agora. Tente novamente.');
    }
  };

  const handleRestoreFile = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!parsed || typeof parsed !== 'object') throw new Error('formato inválido');
        const ok = window.confirm('Isso vai SUBSTITUIR todos os dados atuais pelos dados desse arquivo de backup. Quer continuar?');
        if (!ok) return;
        setData(normalizeData(parsed));
      } catch (err) {
        alert('Não foi possível ler esse arquivo. Verifique se é um backup .json gerado por este app.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <>
      <input ref={fileInputRef} type="file" accept="application/json" style={{ display: 'none' }} onChange={handleRestoreFile} />
      <button
        type="button"
        className={`ec-btn ec-btn-ghost ec-btn-xs ${justBackedUp ? 'is-copied' : ''}`}
        onClick={downloadBackup}
        title="Baixar backup local (.json)"
      >
        {justBackedUp ? <Check size={12} /> : <Download size={12} />}
        <span>{justBackedUp ? 'Baixado' : 'Backup'}</span>
      </button>
      <button
        type="button"
        className="ec-btn ec-btn-ghost ec-btn-xs"
        onClick={() => fileInputRef.current?.click()}
        title="Restaurar a partir de um backup .json"
      >
        <Upload size={12} /><span>Restaurar</span>
      </button>
    </>
  );
}
