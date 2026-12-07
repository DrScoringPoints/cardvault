import { useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { BASIS_RULE, CONDITION_RULE, COLLECTION_WORTH_RULE, collectionWorth, money } from '../lib/stats';
import { additionDays, currentGain, gainChange, localDay, movers, recentlyAdded, topCards, tradeList, wantListText } from '../lib/portfolio';
import { numberFor, rarityFor } from '../lib/printings';
import { go } from '../lib/useHash';
import type { WorthSnapshot } from '../lib/types';
import { ShareButton } from './ShareBox';
import { Stat } from './ui';

function Chart({ snaps, mode }: { snaps: WorthSnapshot[]; mode: 'value' | 'gain' }) {
  const rows = mode === 'gain' ? snaps.filter((s) => s.gain != null) : snaps;
  if (rows.length < 2) return <p className="muted small">The chart starts once there are two days of history. A snapshot is saved each day you open the app.</p>;
  const W = 640, H = 180, P = 10;
  const val = (s: WorthSnapshot) => (mode === 'gain' ? s.gain! : s.worth);
  const vals = rows.map(val);
  const min = Math.min(...vals, mode === 'gain' ? 0 : Infinity), max = Math.max(...vals, mode === 'gain' ? 0 : -Infinity);
  const span = max - min || 1;
  const x = (i: number) => P + (i / (rows.length - 1)) * (W - 2 * P);
  const y = (v: number) => H - P - ((v - min) / span) * (H - 2 * P);
  const adds = additionDays(rows);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={mode === 'gain' ? 'Gain/loss over time' : 'Collection value over time'} preserveAspectRatio="none">
        {mode === 'gain' && <line x1={P} x2={W - P} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.25)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        <polyline points={rows.map((s, i) => `${x(i)},${y(val(s))}`).join(' ')} fill="none" stroke={mode === 'gain' ? '#34d399' : 'url(#cvg)'} strokeWidth="3" vectorEffect="non-scaling-stroke" />
        {rows.map((s, i) => adds.has(s.date) ? <circle key={s.date} cx={x(i)} cy={y(val(s))} r="4" fill="#fbbf24"><title>{s.date}: cards added</title></circle> : null)}
        <defs><linearGradient id="cvg" x1="0" x2="1"><stop offset="0" stopColor="#7c5cff" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs>
      </svg>
      <figcaption className="muted small">{rows[0].date}: {money(val(rows[0]))} → {rows[rows.length - 1].date}: {money(val(rows[rows.length - 1]))} · <span style={{ color: '#fbbf24' }}>●</span> cards added that day{mode === 'value' ? ' (value jumps there are additions, not gains)' : ''}</figcaption>
    </figure>
  );
}

const Delta = ({ c }: { c: { diff: number; pct: number | null } | null }) => c
  ? <span className={c.diff >= 0 ? 'ok' : 'warn'}>{c.diff >= 0 ? '+' : ''}{money(c.diff)}{c.pct != null ? ` (${c.diff >= 0 ? '+' : ''}${c.pct.toFixed(1)}%)` : ''}</span>
  : <span className="muted">not enough history</span>;

const monthYear = (day?: string) => {
  if (!day) return 'today';
  const [y, m] = day.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};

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
        <h2>History</h2>
        <div className="seg" role="group" aria-label="Chart">
          <button className={mode === 'value' ? 'on' : ''} onClick={() => setMode('value')}>Total value</button>
          <button className={mode === 'gain' ? 'on' : ''} onClick={() => setMode('gain')}>Gain/loss</button>
        </div>
        <Chart snaps={snaps} mode={mode} />
      </section>

      <section className="panel">
        <h2>Top 10 most valuable</h2>
        <div className="table">
          {top.map((e) => (
            <button key={e.key} className="row row-as-btn" onClick={() => go(`/card/${encodeURIComponent(e.name)}`)}>
              <div className="row-main"><span className="row-name">{e.name}</span><span className="row-sub"><span className="mono">{e.number}</span> {e.rarity}{e.edition === '1st' ? ' · 1st Ed' : ''}{e.condition !== 'NM' ? ` · ${e.condition}` : ''}{e.qty > 1 ? ` · ×${e.qty}` : ''}</span></div>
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
