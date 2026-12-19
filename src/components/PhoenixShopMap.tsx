import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CITY_LABELS, MAP_H, MAP_W, METRO_AREAS, METRO_SHOPS, directionsUrl, project, type MetroArea, type MetroShop } from '../data/phoenix-shops';
import geo from '../data/phoenix-geo.json';
import { playVaultClick } from '../lib/vault-audio';

type Geo = { w: number; h: number; freeways: Record<string, string>; freewaysMinor: Record<string, string>; arterials: string; preserves: Array<{ name: string; d: string }>; rivers: string };
const GEO = geo as Geo;

/** Highway shield badges placed on real lat/lng points along each route. */
const SHIELDS: Array<{ label: string; lat: number; lng: number; kind: 'loop' | 'interstate' | 'state' }> = [
  { label: '101', lat: 33.6405, lng: -112.012, kind: 'loop' },
  { label: '101', lat: 33.612, lng: -112.2725, kind: 'loop' },
  { label: '101', lat: 33.446, lng: -111.888, kind: 'loop' },
  { label: '202', lat: 33.4555, lng: -111.963, kind: 'loop' },
  { label: '202', lat: 33.378, lng: -111.716, kind: 'loop' },
  { label: '202', lat: 33.2915, lng: -111.972, kind: 'loop' },
  { label: '303', lat: 33.585, lng: -112.392, kind: 'loop' },
  { label: '303', lat: 33.652, lng: -112.218, kind: 'loop' },
  { label: '10', lat: 33.4625, lng: -112.52, kind: 'interstate' },
  { label: '10', lat: 33.352, lng: -111.955, kind: 'interstate' },
  { label: '17', lat: 33.735, lng: -112.1175, kind: 'interstate' },
  { label: '17', lat: 33.556, lng: -112.1175, kind: 'interstate' },
  { label: '60', lat: 33.3947, lng: -111.66, kind: 'state' },
  { label: '60', lat: 33.547, lng: -112.206, kind: 'state' },
  { label: '51', lat: 33.578, lng: -112.038, kind: 'state' },
  { label: '24', lat: 33.3745, lng: -111.637, kind: 'state' },
];

const MAJOR = ['101', '202', '303', '10', '17', '60', '51', '24'];
const MIN_K = 1;
const MAX_K = 6;

interface View { k: number; tx: number; ty: number }
const HOME: View = { k: 1, tx: 0, ty: 0 };

function clampView(v: View): View {
  const k = Math.min(MAX_K, Math.max(MIN_K, v.k));
  const tx = Math.min(0, Math.max(MAP_W - MAP_W * k, v.tx));
  const ty = Math.min(0, Math.max(MAP_H - MAP_H * k, v.ty));
  return { k, tx, ty };
}

/** Nudge pins that sit on top of each other (Avondale/Goodyear Dysart cluster) so each stays tappable. */
function spreadPins(shops: MetroShop[]) {
  const pins = shops.map((s) => ({ shop: s, ...project(s.lat, s.lng), ox: 0, oy: 0 }));
  for (let iter = 0; iter < 40; iter++) {
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 1; j < pins.length; j++) {
        const a = pins[i], b = pins[j];
        let dx = (b.x + b.ox) - (a.x + a.ox), dy = (b.y + b.oy) - (a.y + a.oy);
        let d = Math.hypot(dx, dy);
        const min = 56; // vc37: pins are 25 units wide but each tap target is 48 units; keep tap targets apart at overview
        if (d < min) {
          if (d < 0.01) { dx = 1; dy = 0; d = 1; }
          const push = (min - d) / 2;
          a.ox -= (dx / d) * push; a.oy -= (dy / d) * push;
          b.ox += (dx / d) * push; b.oy += (dy / d) * push;
        }
      }
    }
  }
  return pins;
}

function Shield({ label, x, y, kind, s }: { label: string; x: number; y: number; kind: 'loop' | 'interstate' | 'state'; s: number }) {
  const w = (label.length > 2 ? 30 : 25) * s;
  const h = 20 * s;
  return (
    <g transform={`translate(${x.toFixed(1)},${y.toFixed(1)})`} className="phx-shield" pointerEvents="none">
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={kind === 'interstate' ? 7 * s : 4 * s}
        fill="url(#phxShieldFill)" stroke="#f1d58a" strokeWidth={1.2 * s} />
      <rect x={-w / 2 + 2 * s} y={-h / 2 + 2 * s} width={w - 4 * s} height={h - 4 * s} rx={3 * s} fill="none" stroke="rgba(241,213,138,0.35)" strokeWidth={0.6 * s} />
      <text y={4.2 * s} textAnchor="middle" fontSize={12 * s} fontWeight={900} fill="#fbe9b0" style={{ letterSpacing: 0.3 }}>{label}</text>
    </g>
  );
}

export function PhoenixShopMap() {
  const [area, setArea] = useState<MetroArea | 'All'>('All');
  const [selectedId, setSelectedId] = useState<string | null>('play-or-draw-avondale');
  const [view, setView] = useState<View>(HOME);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; k: number } | null>(null);
  const dragged = useRef(false);
  const pins = useMemo(() => spreadPins(METRO_SHOPS), []);
  const selected = METRO_SHOPS.find((s) => s.id === selectedId) ?? null;
  const visible = (s: MetroShop) => area === 'All' || s.area === area;
  const inv = 1 / view.k; // keeps pins, labels and shields a constant screen size while zooming

  /** Convert a client point to map (viewBox) coordinates. */
  const toMap = useCallback((cx: number, cy: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((cx - r.left) / r.width) * MAP_W, y: ((cy - r.top) / r.height) * MAP_H };
  }, []);

  const zoomAt = useCallback((factor: number, at?: { x: number; y: number }) => {
    setView((v) => {
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
      const p = at ?? { x: MAP_W / 2, y: MAP_H / 2 };
      const ratio = k / v.k;
      return clampView({ k, tx: p.x - (p.x - v.tx) * ratio, ty: p.y - (p.y - v.ty) * ratio });
    });
  }, []);

  // Wheel zoom needs a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, toMap(e.clientX, e.clientY));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, toMap]);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.currentTarget as SVGSVGElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragged.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), k: view.k };
    }
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, cur);
    const r = svgRef.current!.getBoundingClientRect();
    const sx = MAP_W / r.width, sy = MAP_H / r.height;
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = toMap((a.x + b.x) / 2, (a.y + b.y) / 2);
      const target = pinch.current.k * (dist / pinch.current.dist);
      setView((v) => {
        const k = Math.min(MAX_K, Math.max(MIN_K, target));
        const ratio = k / v.k;
        return clampView({ k, tx: mid.x - (mid.x - v.tx) * ratio, ty: mid.y - (mid.y - v.ty) * ratio });
      });
      dragged.current = true;
      return;
    }
    const dx = (cur.x - prev.x) * sx, dy = (cur.y - prev.y) * sy;
    if (Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y) > 1) dragged.current = true;
    setView((v) => clampView({ ...v, tx: v.tx + dx, ty: v.ty + dy }));
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const selectPin = (id: string) => {
    if (dragged.current) return;
    playVaultClick();
    setSelectedId(id);
  };

  const freewayPaths = (keys: string[], src: Record<string, string>, cls: string) =>
    keys.filter((k) => src[k]).map((k) => <path key={`${cls}-${k}`} d={src[k]} className={cls} />);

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
        <div className="phx-map-canvas">
        <svg ref={svgRef} viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="phx-map-svg" role="img"
          aria-label="Dark-mode map of Phoenix metro freeways with card shop pins"
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <defs>
            <radialGradient id="phxBg" cx="48%" cy="42%" r="75%">
              <stop offset="0%" stopColor="#1c2740" />
              <stop offset="55%" stopColor="#141b29" />
              <stop offset="100%" stopColor="#0b1019" />
            </radialGradient>
            <linearGradient id="phxPin" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fff6cf" />
              <stop offset="40%" stopColor="#f0c95e" />
              <stop offset="75%" stopColor="#c3932f" />
              <stop offset="100%" stopColor="#7a5a17" />
            </linearGradient>
            <linearGradient id="phxShieldFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2a3142" />
              <stop offset="100%" stopColor="#0d1119" />
            </linearGradient>
            <linearGradient id="phxBrass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f7e3a1" />
              <stop offset="50%" stopColor="#c9a04a" />
              <stop offset="100%" stopColor="#7d5f1e" />
            </linearGradient>
            <radialGradient id="phxHalo">
              <stop offset="0%" stopColor="rgba(255,226,140,0.75)" />
              <stop offset="60%" stopColor="rgba(245,200,90,0.28)" />
              <stop offset="100%" stopColor="rgba(245,200,90,0)" />
            </radialGradient>
            <filter id="phxGlow" x="-5%" y="-5%" width="110%" height="110%">
              <feGaussianBlur stdDeviation="3.2" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
            <filter id="phxPinShadow" x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow dx="0" dy="2" stdDeviation="2" floodColor="#000" floodOpacity="0.75" />
            </filter>
            <clipPath id="phxClip"><rect x="6" y="6" width={MAP_W - 12} height={MAP_H - 12} rx="10" /></clipPath>
          </defs>

          <rect width={MAP_W} height={MAP_H} fill="url(#phxBg)" />

          <g clipPath="url(#phxClip)">
            <g transform={`translate(${view.tx.toFixed(2)},${view.ty.toFixed(2)}) scale(${view.k.toFixed(4)})`}>
              {/* subtle topographic contour rings */}
              <g fill="none" stroke="rgba(124,166,204,0.07)" strokeWidth="1.2">
                {[60, 110, 160, 210].map((r) => <ellipse key={`a${r}`} cx={project(33.53, -112.55).x} cy={project(33.53, -112.55).y} rx={r * 1.1} ry={r * 0.8} />)}
                {[50, 95, 140].map((r) => <ellipse key={`b${r}`} cx={project(33.40, -111.52).x} cy={project(33.40, -111.52).y} rx={r * 0.9} ry={r * 1.2} />)}
              </g>

              {/* mountain preserves & parks */}
              {GEO.preserves.map((p, i) => <path key={`p${i}`} d={p.d} className="phx-preserve" />)}
              <path d={GEO.rivers} className="phx-river" />

              {/* valley grid arterials */}
              <path d={GEO.arterials} className="phx-arterial" />

              {/* freeways: glow + dark casing + luminous core */}
              <g filter="url(#phxGlow)" opacity={0.55}>
                {freewayPaths(MAJOR, GEO.freeways, 'phx-fw-glow')}
              </g>
              {freewayPaths(Object.keys(GEO.freewaysMinor), GEO.freewaysMinor, 'phx-fw-minor-casing')}
              {freewayPaths(Object.keys(GEO.freewaysMinor), GEO.freewaysMinor, 'phx-fw-minor')}
              {freewayPaths(MAJOR, GEO.freeways, 'phx-fw-casing')}
              {freewayPaths(MAJOR, GEO.freeways, 'phx-fw-core')}
              {freewayPaths(MAJOR, GEO.freeways, 'phx-fw-shine')}
            </g>

            {/* labels, shields and pins: positioned with the view but drawn at constant screen size */}
            <g transform={`translate(${view.tx.toFixed(2)},${view.ty.toFixed(2)}) scale(${view.k.toFixed(4)})`}>
              {CITY_LABELS.map((c) => {
                const p = project(c.lat, c.lng);
                return (
                  <g key={c.name} transform={`translate(${p.x.toFixed(1)},${p.y.toFixed(1)}) scale(${inv.toFixed(4)})`} pointerEvents="none">
                    <text x={c.dx ?? 0} y={(c.dy ?? 0) + 5} textAnchor={c.anchor ?? 'middle'} className={`phx-city ${['Phoenix', 'Mesa', 'Scottsdale', 'Glendale'].includes(c.name) ? 'is-major' : ''}`}>{c.name}</text>
                  </g>
                );
              })}
              {SHIELDS.map((sh, i) => {
                const p = project(sh.lat, sh.lng);
                return <Shield key={`s${i}`} label={sh.label} x={p.x} y={p.y} kind={sh.kind} s={inv * 1.25} />;
              })}
              {/* vc37: thin leader lines from a nudged pin back to the shop's real map location; the nudge fades as 1/k^2 so zoomed-in pins sit on their real spots */}
              {pins.map(({ shop, x, y, ox, oy }) => (Math.hypot(ox, oy) > 3 ? (
                <g key={'lead-' + shop.id} pointerEvents="none" opacity={visible(shop) ? 0.85 : 0.3}>
                  <line x1={x} y1={y} x2={x + ox / (view.k * view.k)} y2={y + oy / (view.k * view.k)} stroke="#f6dc8c" strokeWidth={1.1 * inv} strokeDasharray={(2.5 * inv) + ' ' + (2 * inv)} />
                  <circle cx={x} cy={y} r={2.2 * inv} fill="#f6dc8c" stroke="#2a1d05" strokeWidth={0.6 * inv} />
                </g>
              ) : null))}
              {pins.map(({ shop, x, y, ox, oy }) => {
                const on = shop.id === selectedId;
                const dim = !visible(shop);
                return (
                  <g key={shop.id} transform={`translate(${(x + ox / (view.k * view.k)).toFixed(1)},${(y + oy / (view.k * view.k)).toFixed(1)}) scale(${inv.toFixed(4)})`}>
                    <g className={`phx-pin ${on ? 'is-selected' : ''} ${dim ? 'is-dim' : ''}`}
                      role="button" tabIndex={0} aria-label={`${shop.name}, ${shop.city}`} aria-pressed={on}
                      data-shop-pin={shop.id}
                      onClick={() => selectPin(shop.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playVaultClick(); setSelectedId(shop.id); } }}>
                      <circle r="24" fill="transparent" />
                      {on && <circle r="27" fill="url(#phxHalo)" className="phx-pin-halo" />}
                      {on && <circle r="19" fill="none" stroke="#ffe7a0" strokeWidth="1.8" opacity="0.95" />}
                      <g filter="url(#phxPinShadow)">
                        <circle r="12.5" fill="url(#phxPin)" stroke="#2a1d05" strokeWidth="1.6" />
                        <circle r="9.2" fill="none" stroke="rgba(70,48,8,0.55)" strokeWidth="0.9" />
                        <path d="M0,-7 L6.2,-1.5 L3.8,6.5 L-3.8,6.5 L-6.2,-1.5 Z" fill="rgba(255,248,214,0.55)" stroke="rgba(80,55,10,0.7)" strokeWidth="0.7" />
                        <path d="M0,-7 L0,6.5 M-6.2,-1.5 L6.2,-1.5" stroke="rgba(80,55,10,0.45)" strokeWidth="0.6" />
                      </g>
                      {shop.favorite && (
                        <g transform="translate(9,-10)">
                          <circle r="6" fill="#1a1206" stroke="#f6dc8c" strokeWidth="1" />
                          <path d="M-3.6,2 L-4.2,-2.4 L-1.8,-0.6 L0,-3.6 L1.8,-0.6 L4.2,-2.4 L3.6,2 Z" fill="#ffe08a" />
                        </g>
                      )}
                    </g>
                  </g>
                );
              })}
            </g>
          </g>

          {/* ornate brass frame with corner brackets */}
          <rect x="6" y="6" width={MAP_W - 12} height={MAP_H - 12} rx="10" fill="none" stroke="url(#phxBrass)" strokeWidth="3" pointerEvents="none" />
          <rect x="12" y="12" width={MAP_W - 24} height={MAP_H - 24} rx="7" fill="none" stroke="rgba(241,213,138,0.28)" strokeWidth="1" pointerEvents="none" />
          {[[14, 14, 1, 1], [MAP_W - 14, 14, -1, 1], [14, MAP_H - 14, 1, -1], [MAP_W - 14, MAP_H - 14, -1, -1]].map(([x, y, sx, sy], i) => (
            <path key={`c${i}`} d={`M${x},${y + sy * 34} L${x},${y} L${x + sx * 34},${y}`} fill="none" stroke="#f3dc95" strokeWidth="4" strokeLinecap="round" pointerEvents="none" />
          ))}

          {/* compass rose */}
          <g transform={`translate(${MAP_W - 62},70)`} pointerEvents="none" className="phx-compass">
            <circle r="34" fill="rgba(10,14,22,0.72)" stroke="url(#phxBrass)" strokeWidth="2" />
            <circle r="27" fill="none" stroke="rgba(241,213,138,0.35)" strokeWidth="0.8" />
            {[45, 135, 225, 315].map((a) => <path key={a} d="M0,0 L-5,-9 L0,-20 L5,-9 Z" transform={`rotate(${a})`} fill="#8d7340" stroke="#3a2c10" strokeWidth="0.5" />)}
            <path d="M0,-30 L6,0 L0,30 L-6,0 Z" fill="url(#phxBrass)" stroke="#3a2c10" strokeWidth="0.6" />
            <path d="M-30,0 L0,6 L30,0 L0,-6 Z" fill="#b8923f" stroke="#3a2c10" strokeWidth="0.6" />
            <path d="M0,-30 L6,0 L0,0 Z" fill="#fff1bf" />
            <circle r="3" fill="#1a1206" stroke="#f6dc8c" strokeWidth="1" />
            <text y="-37" textAnchor="middle" fontSize="13" fontWeight="900" fill="#fbe9b0">N</text>
          </g>
        </svg>
        <div className="phx-zoom" role="group" aria-label="Map zoom controls">
          <button type="button" aria-label="Zoom in" data-map-zoom="in" onClick={() => { playVaultClick(); zoomAt(1.5); }}>+</button>
          <button type="button" aria-label="Zoom out" data-map-zoom="out" onClick={() => { playVaultClick(); zoomAt(1 / 1.5); }}>−</button>
          <button type="button" aria-label="Reset map view" data-map-zoom="reset" onClick={() => { playVaultClick(); setView(HOME); }}>Reset</button>
        </div>

        </div>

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
      <p className="phx-map-hint muted small">Drag to pan, pinch or use + / − to zoom. Tap a gold medallion for the shop's website, TCGplayer store and directions. ★ marks your regular shops.</p>
    </section>
  );
}
