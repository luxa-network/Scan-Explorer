import { useEffect, useState } from 'react';

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #00ffcc, #0284c7)',
  'linear-gradient(135deg, #38bdf8, #818cf8)',
  'linear-gradient(135deg, #34d399, #059669)',
  'linear-gradient(135deg, #f59e0b, #ef4444)',
  'linear-gradient(135deg, #a78bfa, #ec4899)',
];

const keybaseCache = new Map();

function pickGradient(seed = '') {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

function getInitials(moniker = '') {
  const clean = moniker.trim();
  if (!clean) return 'V';
  const parts = clean.split(/[\s._|-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export function ValidatorAvatar({ moniker, identity, customSrc, size = 34 }) {
  const [kbImage, setKbImage] = useState(() => ({
    identity,
    url: identity && keybaseCache.has(identity) ? keybaseCache.get(identity) : null,
  }));
  const [imgFailed, setImgFailed] = useState(false);
  const kbUrl = kbImage.identity === identity ? kbImage.url : null;

  useEffect(() => {
    setImgFailed(false);
    if (!identity || customSrc) {
      setKbImage({ identity, url: null });
      return;
    }
    if (keybaseCache.has(identity)) {
      setKbImage({ identity, url: keybaseCache.get(identity) });
      return;
    }

    let active = true;
    setKbImage({ identity, url: null });
    fetch(`https://keybase.io/_/api/1.0/user/lookup.json?key_suffix=${encodeURIComponent(identity)}&fields=pictures`)
      .then(response => {
        if (!response.ok) throw new Error(`Keybase lookup failed: HTTP ${response.status}`);
        return response.json();
      })
      .then(data => {
        const candidate = data?.them?.[0]?.pictures?.primary?.url;
        const url = typeof candidate === 'string' && candidate ? candidate : null;
        keybaseCache.set(identity, url);
        if (active) setKbImage({ identity, url });
      })
      .catch(error => {
        keybaseCache.set(identity, null);
        if (active) console.warn('Could not load validator avatar from Keybase.', error);
      });

    return () => { active = false; };
  }, [identity, customSrc]);

  const src = customSrc || kbUrl;
  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={moniker || 'Validator'}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="val-avatar"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      className="val-avatar val-fallback"
      style={{
        width: size,
        height: size,
        background: pickGradient(moniker || identity || 'luxa'),
        fontSize: Math.max(11, Math.round(size * 0.36)),
      }}
      aria-hidden="true"
    >
      {getInitials(moniker)}
    </span>
  );
}

export const Card = ({ k, v, hint, icon, badge }) => (
  <div className="card">
    <div className="card-top">
      <small>{k}</small>
      {badge && <span className="card-badge">{badge}</span>}
      {icon && <span className="card-ico">{icon}</span>}
    </div>
    <div className="card-val">{v}</div>
    {hint && <em>{hint}</em>}
  </div>
);
export const Pill = ({ ok }) => <span className={'pill ' + (ok ? 'ok' : 'bad')}>{ok ? 'Success' : 'Failed'}</span>;
export function Copy({ text }) {
  const [done, setDone] = useState(false);
  const click = () => { navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1200); };
  return <button className="copy" onClick={click}>{done ? 'Copied' : 'Copy'}</button>;
}
export const Table = ({ head, rows }) => (
  <div className="scroll">
    <table>
      <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
    </table>
  </div>
);
export const Load = ({ s, children }) =>
  s.data ? children(s.data) : s.error ? (
    <>
      <p className="err">Could not load data: {s.error}</p>
      <p className="muted">Check that the LCD endpoint is reachable and allows CORS, then try again.</p>
    </>
  ) : <div className="skeleton" />;
