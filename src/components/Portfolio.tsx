import { useMemo, useRef, useState, type PointerEvent as PE } from 'react';
import { useStore } from '../lib/useStore';
import { BASIS_RULE, CONDITION_RULE, COLLECTION_WORTH_RULE, collectionWorth, money } from '../lib/stats';
import { additionDays, CHART_RANGES, chartChange, chartSeries, currentGain, formatChartDate, gainChange, todayChange, localDay, movers, recentlyAdded, topCards, tradeList, wantListText, type ChartPoint, type ChartRangeId } from '../lib/portfolio';
import { numberFor, rarityFor } from '../lib/printings';
import { go } from '../lib/useHash';
import type { WorthSnapshot } from '../lib/types';
import { ShareButton } from './ShareBox';
import { Stat } from './ui';

function Delta({ c, className = '' }: { c: { diff: number; pct: number | null } | null; className?: string }) {
  if (!c) return <span className="muted">—</span>;
  const up = c.diff >= 0;
  return (
    <span className={`${up ? 'ok' : 'down'} ${className}`}>
      {up ? '+' : ''}{money(c.diff)}{c.pct != null ? ` (${up ? '+' : ''}${c.pct.toFixed(2)}%)` : ''}
    </span>
  );
}

function HistoryChart({
  series, mode, adds, scrub, onScrub,
}: {
  series: ChartPoint[]; mode: 'value' | 'gain'; adds: Set<string>;
  scrub: number | null; onScrub: (i: number | null) => void;
}) {
  const W = 640, H = 200, P = 16;
  const short = series.length < 2;
  const start = series[0]?.value ?? 0;
  const end = series[series.length - 1]?.value ?? start;
  const up = end >= start;
  const color = up ? '#34d399' : '#fb7185';
  const vals = short ? [start, start] : series.map((p) => p.value);
  const min = Math.min(...vals, start);
  const max = Math.max(...vals, start);
  const span = max - min || 1;
  const xAt = (i: number, n: number) => {
    if (short) return P + (0.68 + i * 0.22) * (W - 2 * P);
    return P + (n <= 1 ? 0.5 : i / (n - 1)) * (W - 2 * P);
  };
  const y = (v: number) => H - P - ((v - min) / span) * (H - 2 * P);
  const n = short ? 2 : series.length;
  const pts = (short ? [start, start] : vals).map((v, i) => `${xAt(i, n)},${y(v)}`).join(' ');
  const active = scrub != null ? scrub : series.length - 1;
  const box = useRef<SVGSVGElement>(null);
  const pick = (e: PE<SVGSVGElement>) => {
    const el = box.current;
    if (!el || short) return;
    const r = el.getBoundingClientRect();
    const t = r.width ? (e.clientX - r.left) / r.width : 0;
    const x = t * W;
    let best = 0, dist = Infinity;
    for (let i = 0; i < series.length; i++) {
      const d = Math.abs(xAt(i, series.length) - x);
      if (d < dist) { dist = d; best = i; }
    }
    onScrub(best);
  };
  return (
    <figure className="chart rh-chart">
      <svg
        ref={box}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={mode === 'gain' ? 'Gain/loss over time' : 'Collection value over time'}
        preserveAspectRatio="none"
        className="rh-svg"
        onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); pick(e); }}
        onPointerMove={(e) => { if (e.buttons || e.pressure) pick(e); }}
        onPointerUp={() => onScrub(null)}
        onPointerCancel={() => onScrub(null)}
      >
        <line x1={P} x2={W - P} y1={y(start)} y2={y(start)} stroke="rgba(255,255,255,.35)" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
        <polyline points={pts} fill="none" stroke={color} strokeWidth="3" vectorEffect="non-scaling-stroke" />
        {!short && series.map((s, i) => adds.has(s.date) ? <circle key={s.date} cx={xAt(i, series.length)} cy={y(s.value)} r="4" fill="#fbbf24"><title>{s.date}: cards added</title></circle> : null)}
        {!short && active >= 0 && series[active] && (
          <circle cx={xAt(active, series.length)} cy={y(series[active].value)} r="6" fill={color} stroke="#0b0e1a" strokeWidth="2" />
        )}
      </svg>
      {short
        ? <figcaption className="muted small">History builds daily. A snapshot is saved each day you open the app or sync — no past days are filled in.</figcaption>
        : <figcaption className="muted small">{formatChartDate(series[0].date)} {money(series[0].value)} → {formatChartDate(series[series.length - 1].date)} {money(series[series.length - 1].value)} · <span style={{ color: '#fbbf24' }}>●</span> cards added that day{mode === 'value' ? ' (value jumps there are additions, not gains)' : ''}</figcaption>}
    </figure>
  );
}

const monthYear = (day?: string) => {
  if (!day) return 'today';
  const [y, m] = day.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};


function RhHero({ snaps, mode, setMode, live }: {
  snaps: WorthSnapshot[]; mode: 'value' | 'gain'; setMode: (m: 'value' | 'gain') => void;
  live: { date: string; value: number; gain: number };
}) {
  const [range, setRange] = useState<ChartRangeId>('All');
  const [scrub, setScrub] = useState<number | null>(null);
  const days = CHART_RANGES.find((r) => r.id === range)!.days;
  const series = useMemo(() => chartSeries(snaps, mode, days, live), [snaps, mode, days, live]);
  const adds = useMemo(() => additionDays(snaps), [snaps]);
  const day = todayChange(snaps, live, mode);
  const over = chartChange(series);
  const point = scrub != null && series[scrub] ? series[scrub] : null;
  const shown = point ? point.value : (mode === 'gain' ? live.gain : live.value);
  const change = point && series[0] ? { diff: point.value - series[0].value, pct: series[0].value !== 0 ? ((point.value - series[0].value) / Math.abs(series[0].value)) * 100 : null } : day;
  const up = (change?.diff ?? 0) >= 0;
  return (
    <div className="rh-hero">
      <div className={`rh-total ${up ? 'up' : 'down'}`}>
        <div className="rh-value">{money(shown)}</div>
        <div className="rh-change">
          <Delta c={change} />
          <span className="muted small">{point ? formatChartDate(point.date) : (day.since ? 'today' : 'no earlier day yet')}</span>
        </div>
      </div>
      <HistoryChart series={series} mode={mode} adds={adds} scrub={scrub} onScrub={setScrub} />
      <div className="rh-ranges" role="group" aria-label="Chart range">
        {CHART_RANGES.map((r) => (
          <button key={r.id} className={range === r.id ? 'on' : ''} onClick={() => { setRange(r.id); setScrub(null); }}>{r.id}</button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Chart">
        <button className={mode === 'value' ? 'on' : ''} onClick={() => { setMode('value'); setScrub(null); }}>Total value</button>
        <button className={mode === 'gain' ? 'on' : ''} onClick={() => { setMode('gain'); setScrub(null); }}>Gain/loss</button>
      </div>
      {over && series.length >= 2 && <p className="muted small">{range} {over.diff >= 0 ? 'up' : 'down'} {money(Math.abs(over.diff))} from {formatChartDate(over.start.date)}.</p>}
    </div>
  );
}

export function Portfolio() {
  const { state } = useStore();
  const { collections } = state.data;
  const snaps = state.data.snapshots ?? [];
  const worth = useMemo(() => collectionWorth(collections), [collections]);
  const top = useMemo(() => topCards(collections, 10), [collections]);
  const mv = useMemo(() => movers(collections, state.data.priceMarks, localDay()), [collections, state.data.priceMarks]);
  const recent = useMemo(() => recentlyAdded(collections, 25), [collections]);
  const trades = useMemo(() => tradeList(collections), [collections]);
  const g = useMemo(() => currentGain(collections), [collections]);
  const d7 = gainChange(snaps, g.gain, 7), d30 = gainChange(snaps, g.gain, 30);
  const [mode, setMode] = useState<'value' | 'gain'>('value');
  const since = monthYear(state.data.gainsSince);

  return (
    <>
      <h1 className="title">Portfolio</h1>
      <section className="panel rh-panel">
        <RhHero snaps={snaps} mode={mode} setMode={setMode} live={{ date: localDay(), value: worth.value, gain: g.gain }} />
      </section>
      <section className="summary">
        <div className="stats">
          <Stat label="Collection worth" value={money(worth.value)} sub={`${worth.owned.toLocaleString()} unique cards · ${worth.copies.toLocaleString()} copies`} />
          <Stat label="Total gain/loss" value={<Delta c={{ diff: g.gain, pct: g.basis > 0 ? (g.gain / g.basis) * 100 : null }} />} sub={<>Value {money(g.trackedValue)} − basis {money(g.basis)}{g.untracked ? ` · ${g.untracked} unpriced cards not tracked` : ''}<div>Gains tracked from {since}: cards you owned before then use that day's market value as their basis (no older prices exist).</div></>} />
          <Stat label="Last 7 days" value={<Delta c={d7} />} sub="Price moves only; cards added in the window don't count" />
          <Stat label="Last 30 days" value={<Delta c={d30} />} sub="Price moves only" />
        </div>
      </section>
      <p className="muted small">{BASIS_RULE} {COLLECTION_WORTH_RULE} {CONDITION_RULE}</p>

      <section className="panel">
        <h2>Top 10 most valuable</h2>
        <div className="table">
          {top.map((e) => (
            <button key={e.key} className="row row-as-btn" onClick={() => go(`/card/${encodeURIComponent(e.name)}`)}>
              <div className="row-main"><span className="row-name">{e.name}</span><span className="row-sub"><span className="mono">{e.number}</span> {e.rarity}{e.edition === '1st' ? ' · 1st Ed' : e.edition === 'le' ? ' · Limited Edition' : ''}{e.condition !== 'NM' ? ` · ${e.condition}` : ''}{e.qty > 1 ? ` · ×${e.qty}` : ''}</span></div>
              <span className="price mono">{money(e.value)}</span>
            </button>
          ))}
          {!top.length && <div className="empty">No priced owned cards yet.</div>}
        </div>
      </section>

      <section className="panel">
        <h2>Biggest movers {mv.since && <span className="muted small">since {mv.since}</span>}</h2>
        {!mv.since ? <p className="muted small">Movers show after a second day of price history (prices are captured once a day).</p> : (
          <div className="movers">
            {[['Up', mv.up], ['Down', mv.down]].map(([label, list]) => (
              <div key={label as string}>
                <h3 className="small">{label as string}</h3>
                <div className="table">
                  {(list as typeof mv.up).map((m) => (
                    <div key={m.entry.key} className="row"><div className="row-main" style={{ cursor: 'default' }}><span className="row-name">{m.entry.name}</span><span className="row-sub mono">{m.entry.number} · {money(m.was)} → {money(m.now)}</span></div>
                      <span className={`price mono ${m.diff > 0 ? 'ok' : 'warn'}`}>{m.diff > 0 ? '+' : ''}{money(m.diff)}</span></div>
                  ))}
                  {!(list as typeof mv.up).length && <div className="empty">None</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Recently added</h2>
        <div className="table">
          {recent.map(({ card, col, at }) => (
            <button key={`${col.id}-${card.id}`} className="row row-as-btn" onClick={() => go(`/card/${encodeURIComponent(card.name)}`)}>
              <div className="row-main"><span className="row-name">{card.name}</span><span className="row-sub"><span className="mono">{numberFor(card, col)}</span><span className="chip">{col.name}</span></span></div>
              <span className="muted small">{new Date(at).toLocaleDateString()}</span>
            </button>
          ))}
          {!recent.length && <div className="empty">Nothing marked yet.</div>}
        </div>
      </section>

      <section className="panel">
        <h2>Trade list <span className="muted small">extras worth {money(trades.total)}</span></h2>
        <p className="muted small">Every owned printing with quantity above 1 (one copy kept). Set quantity with the ×1 picker on an owned card.</p>
        <ShareButton title="Trade list" label="Share trade list" disabled={!trades.rows.length}
          text={() => wantListText('Trade list (CardVault)', trades.rows.map((r) => ({ name: r.entry.name, number: r.entry.number, rarity: rarityFor(r.entry.card, r.entry.col), note: `×${r.extra}${r.entry.condition !== 'NM' ? ` ${r.entry.condition}` : ''}` })))} />
        <div className="table" style={{ marginTop: 8 }}>
          {trades.rows.map((r) => (
            <div key={r.entry.key} className="row"><div className="row-main" style={{ cursor: 'default' }}><span className="row-name">{r.entry.name}</span><span className="row-sub mono">{r.entry.number} · {r.entry.rarity} · ×{r.extra} extra</span></div><span className="price mono">{money(r.value)}</span></div>
          ))}
          {!trades.rows.length && <div className="empty">No extras yet.</div>}
        </div>
      </section>
    </>
  );
}
