import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../lib/net.ts';

const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);

/** The join address. On a developer's computer "localhost" is swapped for the Wi-Fi address phones can open. */
export function useJoinUrl(code: string) {
  const [host, setHost] = useState(location.host);
  useEffect(() => {
    if (!local) return;
    fetch(`${API}/api/config`).then((r) => r.json()).then((c: { lanHost: string | null }) => {
      if (c.lanHost) setHost(`${c.lanHost}${location.port ? `:${location.port}` : ''}`);
    }).catch(() => {});
  }, []);
  return `${location.protocol}//${host}/join/${code}`;
}

export function QR({ url, className = '' }: { url: string; className?: string }) {
  const { d, size } = useMemo(() => {
    const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
    let path = '';
    for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) path += `M${x} ${y}h1v1h-1z`;
    return { d: path, size: modules.size };
  }, [url]);
  return (
    <svg viewBox={`-3 -3 ${size + 6} ${size + 6}`} className={className} role="img" aria-label={`QR: ${url}`} shapeRendering="crispEdges">
      <rect x="-3" y="-3" width={size + 6} height={size + 6} fill="#fff" />
      <path d={d} fill="#170b3f" />
    </svg>
  );
}
