import { useEffect, useState } from 'react';
import { fetchAvatarBlob } from '../apiClient';

function initials(name, email) {
  const src = (name || email || '?').trim();
  return src ? src.charAt(0).toUpperCase() : '?';
}

export default function UserAvatar({ user, className = 'ec-user-avatar' }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl = '';
    let cancelled = false;
    setFailed(false);
    setSrc('');

    if (!user?.picture?.trim()) {
      setFailed(true);
      return undefined;
    }

    fetchAvatarBlob()
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [user?.id, user?.picture]);

  if (src && !failed) {
    return <img src={src} alt="" className={className} />;
  }

  return (
    <span className={`${className} ec-user-avatar-fallback`} aria-hidden>
      {initials(user?.name, user?.email)}
    </span>
  );
}
