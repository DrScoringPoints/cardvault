import { useMemo, useState } from 'react';
import { CITY_LABELS, MAP_H, MAP_W, METRO_AREAS, METRO_SHOPS, directionsUrl, project, type MetroArea, type MetroShop } from '../data/phoenix-shops';
import { playVaultClick } from '../lib/vault-audio';

/** Stylized highway arteries drawn through real lat/lng waypoints. */
const HIGHWAYS: Array<{ label: string; pts: Array<[number, number]>; labelAt: [number, number] }> = [
  { label: 'I-10', pts: [[33.47, -112.70], [33.462, -112.45], [33.46, -112.30], [33.448, -112.15], [33.425, -112.08], [33.39, -112.00], [33.35, -111.93], [33.30, -111.84], [33.25, -111.72]], labelAt: [33.47, -112.56] },
  { label: 'I-17', pts: [[33.90, -112.13], [33.78, -112.117], [33.64, -112.117], [33.51, -112.117], [33.425, -112.08]], labelAt: [33.75, -112.117] },
  { label: '101', pts: [[33.685, -112.27], [33.64, -112.117], [33.64, -111.925], [33.52, -111.89], [33.42, -111.89], [33.38, -111.93]], labelAt: [33.655, -111.98] },
  { label: '202', pts: [[33.46, -111.985], [33.38, -111.93], [33.35, -111.80], [33.33, -111.70], [33.30, -111.66], [33.24, -111.69], [33.30, -111.84], [33.36, -111.97]], labelAt: [33.335, -111.66] },
  { label: '303', pts: [[33.76, -112.30], [33.64, -112.36], [33.52, -112.39], [33.44, -112.36]], labelAt: [33.71, -112.33] },
  { label: 'US-60', pts: [[33.39, -111.93], [33.395, -111.80], [33.395, -111.70], [33.40, -111.60], [33.415, -111.50]], labelAt: [33.395, -111.64] },
];

const pathOf = (pts: Array<[number, number]>) =>
  pts.map(([lat, lng], i) => { const p = project(lat, lng); return `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(' ');

/** Nudge pins that sit on top of each other (e.g. Avondale/Goodyear Dysart cluster) so each stays tappable. */
function spreadPins(shops: MetroShop[]) {
  const pins = shops.map((s) => ({ shop: s, ...project(s.lat, s.lng) }));
  for (let iter = 0; iter < 30; iter++) {
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 1; j < pins.length; j++) {
        const a = pins[i], b = pins[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        const min = 15;
        if (d < min) {
          if (d < 0.01) { dx = 1; dy = 0; d = 1; }
          const push = (min - d) / 2;
          a.x -= (dx / d) * push; a.y -= (dy / d) * push;
          b.x += (dx / d) * push; b.y += (dy / d) * push;
        }
      }
    }
  }
  return pins;
}

export function PhoenixShopMap() {
  const [area, setArea] = useState<MetroArea | 'All'>('All');
  const [selectedId, setSelectedId] = useState<string | null>('play-or-draw-avondale');
  const pins = useMemo(() => spreadPins(METRO_SHOPS), []);
  const selected = METRO_SHOPS.find((s) => s.id === selectedId) ?? null;
  const visible = (s: MetroShop) => area === 'All' || s.area === area;

  return (
    <section className="phx-map-wrap" aria-label="Phoenix Metro TCG Shop Map">
      <div className="phx-map-head">
        <span className="shophunt-kicker">PHOENIX METRO TCG SHOP MAP</span>
        <h1>Anthem to San Tan Valley · Buckeye to Apache Junction</h1>
      </div>
      <div className="phx-area-pills" role="group" aria-label="Filter shops by area">
        {(['All', ...METRO_AREAS] as Array<MetroArea | 'All'>).map((a) => (
          <button key={a} type="button" className={`sh-pill ${area === a ? 'on' : ''}`} aria-pressed={area === a}
            onClick={() => { playVaultClick(); setArea(a); }}>
            {a}{a !== 'All' ? ` (${METRO_SHOPS.filter((s) => s.area === a).length})` : ` (${METRO_SHOPS.length})`}
          </button>
        ))}
      </div>

      <div className="phx-map-stage">
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="phx-map-svg" role="img" aria-label="Stylized map of Phoenix metro card shops">
          <defs>
            <radialGradient id="phxBg" cx="50%" cy="45%" r="70%">
              <stop offset="0%" stopColor="#1b1712" />
              <stop offset="100%" stopColor="#070605" />
            </radialGradient>
            <linearGradient id="phxPin" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fff1b8" />
              <stop offset="55%" stopColor="#e2b84f" />
              <stop offset="100%" stopColor="#8d6a1f" />
            </linearGradient>
            <pattern id="phxGrid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M20 0H0V20" fill="none" stroke="rgba(212,175,55,0.06)" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect width={MAP_W} height={MAP_H} fill="url(#phxBg)" />
          <rect width={MAP_W} height={MAP_H} fill="url(#phxGrid)" />
          <rect x="3" y="3" width={MAP_W - 6} height={MAP_H - 6} rx="8" fill="none" stroke="rgba(212,175,55,0.45)" strokeWidth="1.2" />

          {HIGHWAYS.map((h) => {
            const lp = project(h.labelAt[0], h.labelAt[1]);
            return (
              <g key={h.label}>
                <path d={pathOf(h.pts)} fill="none" stroke="rgba(212,175,55,0.28)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                <text x={lp.x} y={lp.y - 3} className="phx-hwy-label" textAnchor="middle">{h.label}</text>
              </g>
            );
          })}

          {CITY_LABELS.map((c) => {
            const p = project(c.lat, c.lng);
            return <text key={c.name} x={p.x} y={p.y} className="phx-city-label" textAnchor={c.anchor ?? 'middle'}>{c.name}</text>;
          })}

          {pins.map(({ shop, x, y }) => {
            const on = shop.id === selectedId;
            const dim = !visible(shop);
            return (
              <g key={shop.id} transform={`translate(${x.toFixed(1)},${y.toFixed(1)})`}
                className={`phx-pin ${on ? 'is-selected' : ''} ${dim ? 'is-dim' : ''}`}
                role="button" tabIndex={0} aria-label={`${shop.name}, ${shop.city}`} aria-pressed={on}
                data-shop-pin={shop.id}
                onClick={() => { playVaultClick(); setSelectedId(shop.id); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(shop.id); } }}>
                <circle r="13" fill="transparent" />
                {on && <circle r="10" className="phx-pin-halo" />}
                <path d="M0,6 C-1.5,3 -6,0.5 -6,-3.5 A6,6 0 1,1 6,-3.5 C6,0.5 1.5,3 0,6 Z" fill="url(#phxPin)" stroke={shop.favorite ? '#fff6cf' : '#5a4310'} strokeWidth={shop.favorite ? 1.3 : 0.8} />
                <circle cy="-3.4" r="2.3" fill="#1a1206" />
              </g>
            );
          })}
        </svg>

        {selected && (
          <div className="phx-detail" data-shop-detail={selected.id} aria-live="polite">
            <div className="phx-detail-top">
              <div>
                <strong className="phx-detail-name">{selected.name}{selected.favorite ? ' ★' : ''}</strong>
                <span className="phx-detail-area">{selected.city} · {selected.area}</span>
              </div>
              <button type="button" className="phx-detail-close" aria-label="Close shop details" onClick={() => setSelectedId(null)}>×</button>
            </div>
            <div className="phx-detail-address">{selected.address}</div>
            <div className="phx-detail-links">
              {selected.website && <a className="phx-link" href={selected.website} target="_blank" rel="noopener noreferrer">Website ↗</a>}
              {selected.tcgplayer && <a className="phx-link" href={selected.tcgplayer} target="_blank" rel="noopener noreferrer">TCGplayer ↗</a>}
              <a className="phx-link phx-link-dir" href={directionsUrl(selected)} target="_blank" rel="noopener noreferrer">Directions ↗</a>
            </div>
          </div>
        )}
      </div>
      <p className="phx-map-hint muted small">Tap a gold pin for the shop's website, TCGplayer store and directions. ★ = your regular shops.</p>
    </section>
  );
}
