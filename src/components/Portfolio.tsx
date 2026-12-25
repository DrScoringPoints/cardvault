import { ExtArtImg } from './ExtArtImg';
import { extendedArtProductForRow } from '../lib/extended-art';
import { replicaReplacement } from '../lib/blgg-art';
import { useEffect } from 'react';
import { getCachedCardId, hydrateCachedCardIds, resolveCardArtId } from '../lib/card-art';
import { playCardFlip, playVaultClick } from '../lib/vault-audio';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as PE } from 'react';
import { useStore } from '../lib/useStore';
import { BASIS_RULE, CONDITION_RULE, COLLECTION_WORTH_RULE, collectionWorth, money } from '../lib/stats';
import { additionDays, CHART_RANGES, chartChange, chartSeries, currentGain, formatChartDate, gainChange, todayChange, localDay, movers, recentlyAdded, topCards, tradeList, wantListText, type ChartPoint, type ChartRangeId } from '../lib/portfolio';
import { numberFor, rarityFor } from '../lib/printings';
import { go } from '../lib/useHash';
import { cardPagePath } from '../lib/card-page-path';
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


function isFoilGrailRarity(rarity: string): boolean {
  return /secret|ghost|ultimate|quarter\s*century|qcr|starlight|collector|prismatic|pharaoh|platinum|gold/i.test(rarity);
}

/**
 * vc37: trophy fallback name that fits inside its frame without ever splitting a word.
 * Words stay whole; lines break only at spaces and after hyphens (<wbr>).
 * The font shrinks from 10px only until the longest word fits, never below MIN_READABLE.
 * If the longest word still cannot fit the narrow acrylic frame at that size, the name box
 * widens into the slot's empty shelf space (never past the slot edges), and the font is sized again.
 */
const MIN_READABLE = 8;
/** vc52 (Beat nit): trophy gold label name that wraps to 2 lines and shrinks just enough to show the whole name, never "…". */
function TrophyPlaqueName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.removeProperty('font-size');
      let size = parseFloat(getComputedStyle(el).fontSize) || 8;
      let guard = 0;
      while ((el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && size > 5 && guard++ < 12) {
        size -= 0.5;
        el.style.setProperty('font-size', `${size}px`, 'important');
      }
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    if (ro && el.parentElement) ro.observe(el.parentElement);
    return () => ro?.disconnect();
  }, [name]);
  return <span ref={ref} className="trophy-name" title={name}>{name}</span>;
}

function TrophyFallbackName({ name }: { name: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const parts = useMemo(() => name.split(/(?<=-)/), [name]);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    const frame = box?.parentElement;
    const slot = frame?.parentElement;
    if (!box || !text || !frame || !slot) return;
    const fit = () => {
      frame.classList.remove('has-wide-fallback');
      frame.style.removeProperty('width');
      box.style.width = '';
      box.style.left = '';
      box.style.paddingLeft = '1px';
      box.style.paddingRight = '1px';
      text.style.overflowWrap = 'normal';
      text.style.wordBreak = 'normal';
      const ctx = document.createElement('canvas').getContext('2d');
      const cs = getComputedStyle(text);
      const longest = (size: number) => {
        if (!ctx) return 0;
        ctx.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
        return Math.max(...parts.map((w) => ctx.measureText(w.trim()).width));
      };
      const innerW = () => box.clientWidth - padX(box);
      const availH = () => box.clientHeight - padTop(box) - padBottom(box);
      const fits = () => text.scrollWidth <= text.clientWidth + 0.5 && text.scrollHeight <= availH() + 0.5;
      const choose = () => {
        // largest size (<= 10) whose longest word fits the width and whose lines fit the height
        let size = 10;
        text.style.fontSize = size + 'px';
        while (size > MIN_READABLE && (longest(size) > innerW() + 0.5 || !fits())) {
          size -= 0.25;
          text.style.fontSize = size + 'px';
        }
        return longest(size) <= innerW() + 0.5 && fits();
      };
      if (choose()) return;
      // widen: grow the acrylic frame itself to the slot width (staying inside the slot), centred on the slot
      const fr = frame.getBoundingClientRect();
      const sr = slot.getBoundingClientRect();
      const cx = fr.left + fr.width / 2;
      const wide = Math.max(fr.width, (Math.min(cx - sr.left, sr.right - cx) - 1) * 2);
      frame.style.setProperty('width', wide + 'px', 'important');
      frame.classList.add('has-wide-fallback');
      box.style.position = 'relative';
      box.style.left = '';
      box.style.width = '';
      choose();
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(frame);
    // when the fallback unmounts (art loads or comes back), give the frame its normal portrait size back
    return () => {
      ro?.disconnect();
      frame.classList.remove('has-wide-fallback');
      frame.style.removeProperty('width');
    };
  }, [name, parts]);
  return (
    <div ref={boxRef} className="trophy-placeholder">
      <span ref={textRef} className="trophy-placeholder-text">
        {parts.map((w, i) => <span key={i}>{w}{i < parts.length - 1 ? <wbr /> : null}</span>)}
      </span>
    </div>
  );
}
function padTop(el: HTMLElement) { return parseFloat(getComputedStyle(el).paddingTop) || 0; }
function padBottom(el: HTMLElement) { return parseFloat(getComputedStyle(el).paddingBottom) || 0; }
function padX(el: HTMLElement) { return (parseFloat(getComputedStyle(el).paddingLeft) || 0) + (parseFloat(getComputedStyle(el).paddingRight) || 0); }

export function Portfolio() {
  const [failedTrophyArt, setFailedTrophyArt] = useState<Set<string>>(() => new Set());
  const { state } = useStore();
  const { collections } = state.data;
  const snaps = state.data.snapshots ?? [];
  const worth = useMemo(() => collectionWorth(collections), [collections]);
  const top = useMemo(() => topCards(collections, 10), [collections]);
  const grails = useMemo(() => top.slice(0, 9), [top]);
  const mv = useMemo(() => movers(collections, state.data.priceMarks, localDay()), [collections, state.data.priceMarks]);
  const recent = useMemo(() => recentlyAdded(collections, 25), [collections]);
  const trades = useMemo(() => tradeList(collections), [collections]);
  const g = useMemo(() => currentGain(collections), [collections]);
  const d7 = gainChange(snaps, g.gain, 7), d30 = gainChange(snaps, g.gain, 30);
  const [mode, setMode] = useState<'value' | 'gain'>('value');
  const [tab, setTab] = useState<'overview' | 'trophy' | 'ledger'>('trophy');
  const [, setArtTick] = useState(0);
  const since = monthYear(state.data.gainsSince);

  // Resolve card art for Top 9 Grail Wall when Trophy Case is opened
  useEffect(() => {
    if (tab !== 'trophy') return;
    let dead = false;
    void hydrateCachedCardIds().then(() => {
      if (!dead) setArtTick((n) => n + 1);
      const missing = grails.map((e) => e.name).filter((n) => getCachedCardId(n) == null);
      if (!missing.length) return;
      void Promise.all(missing.map((n) => resolveCardArtId(n))).then(() => {
        if (!dead) setArtTick((n) => n + 1);
      });
    });
    return () => { dead = true; };
  }, [tab, grails]);

  // Basis vs current market movers for Vault Ledger
  const basisMovers = useMemo(() => {
    const list: Array<{ key: string; name: string; number: string; colName: string; paid: number; now: number; diff: number }> = [];
    for (const col of collections) {
      for (const card of col.cards) {
        if (!card.owned) continue;
        const paid = card.paid ?? card.basis;
        if (paid == null || paid <= 0) continue;
        const entry = top.find((t) => t.card.id === card.id && t.col.id === col.id);
        const nowVal = entry?.unit ?? card.price;
        if (nowVal == null || nowVal <= 0) continue;
        const diff = nowVal - paid;
        if (Math.abs(diff) >= 0.05) {
          list.push({
            key: col.id + ':' + card.id,
            name: card.name,
            number: numberFor(card, col),
            colName: col.name,
            paid,
            now: nowVal,
            diff,
          });
        }
      }
    }
    list.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    return list.slice(0, 15);
  }, [collections, top]);

  const sparkPts = (() => {
    const vals = snaps.slice(-12).map((s) => s.worth).filter((v) => Number.isFinite(v) && v >= 0);
    if (worth.value > 0 && (vals.length === 0 || vals[vals.length - 1] !== worth.value)) vals.push(worth.value);
    const pts = vals.length >= 2 ? vals : [Math.max(1, worth.value * 0.88), Math.max(1, worth.value * 0.94), Math.max(1, worth.value * 0.92), Math.max(1, worth.value)];
    const w = 136, h = 62;
    const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
    return pts.map((v, i) => `${((i / (pts.length - 1)) * (w - 12) + 6).toFixed(1)},${(h - 8 - ((v - min) / span) * (h - 16)).toFixed(1)}`).join(' ');
  })();

  return (
    <div className={`portfolio-page vault-cabinet-page${tab === 'trophy' ? '' : ' is-scroll-tab'}`} data-tab={tab}>
      {/* Glass-and-Brass Vault Display Cabinet Header */}
      <section className="vault-cabinet-bezel">
        <div className="vault-cabinet-lights" aria-hidden="true">
          <span /><span /><span />
        </div>
        <div className="vault-cabinet-top-grid">
          <div className="vault-brass-wealth-plate">
            <span className="vault-plate-screw tl" aria-hidden="true" />
            <span className="vault-plate-screw tr" aria-hidden="true" />
            <span className="vault-plate-screw bl" aria-hidden="true" />
            <span className="vault-plate-screw br" aria-hidden="true" />
            <span className="vault-wealth-kicker">TOTAL VAULT VALUE</span>
            <strong className="vault-wealth-amount mono">{money(worth.value)}</strong>
            <span className="vault-wealth-sub mono">{worth.owned.toLocaleString()} unique · {worth.copies.toLocaleString()} copies</span>
          </div>
          <div className="vault-smoked-spark-box" aria-hidden="true">
            <svg viewBox="0 0 136 62" className="vault-etched-spark">
              <polyline points={sparkPts} fill="none" stroke="#f5d77f" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <button type="button" className="vault-cabinet-poll-link" onClick={() => { playVaultClick(); go('/top25'); }}>
              Top 25 Poll →
            </button>
          </div>
        </div>

        {/* Engraved Brass Selector Tabs */}
        <div className="vault-brass-tabs" role="tablist" aria-label="Portfolio sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'overview'}
            className={`vault-brass-tab ${tab === 'overview' ? 'is-active' : ''}`}
            onClick={() => { playVaultClick(); setTab('overview'); }}
          >
            OVERVIEW
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'trophy'}
            className={`vault-brass-tab ${tab === 'trophy' ? 'is-active' : ''}`}
            onClick={() => { playVaultClick(); setTab('trophy'); }}
          >
            TROPHY CASE
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ledger'}
            className={`vault-brass-tab ${tab === 'ledger' ? 'is-active' : ''}`}
            onClick={() => { playVaultClick(); setTab('ledger'); }}
          >
            LEDGER
          </button>
        </div>
      </section>

      {tab === 'overview' && (
        <>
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
      )}

      {tab === 'trophy' && (
        <section className="trophy-case-wrap" aria-label="Trophy Case — Top 9 Grail Wall">
          <div className="trophy-case-head">
            <div>
              <span className="trophy-kicker">VAULT DISPLAY CASE</span>
              <h2>Top 9 Grail Wall</h2>
            </div>
            <button type="button" className="btn" onClick={() => go('/top25')}>Full Top 25 →</button>
          </div>
          {!grails.length ? (
            <div className="panel"><div className="empty">No priced owned cards yet.</div></div>
          ) : (
            <div className="trophy-grid">
              {grails.map((e, i) => {
                const cid = getCachedCardId(e.name);
                const foil = isFoilGrailRarity(e.rarity);
                return (
                  <button
                    key={e.key}
                    type="button"
                    className={`trophy-slot ${foil ? 'is-foil' : ''} ${i === 0 ? 'is-crown' : ''}`}
                    onClick={() => { playCardFlip(); go(cardPagePath(e.name, e.number, e.rarity)); }}
                  >
                    <span className="trophy-rank mono">#{i + 1}</span>
                    <div className="trophy-card-frame">
                      {(cid || extendedArtProductForRow(e)) && !failedTrophyArt.has(e.key) ? (
                        <ExtArtImg
                          productId={extendedArtProductForRow(e) ?? replicaReplacement(cid ?? undefined)}
                          small
                          fallback={`https://images.ygoprodeck.com/images/cards_small/${cid}.jpg`}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          onError={() => setFailedTrophyArt((prev) => { const next = new Set(prev); next.add(e.key); return next; })}
                        />
                      ) : (
                        <TrophyFallbackName name={e.name} />
                      )}
                      {foil && <span className="trophy-foil-glint" aria-hidden="true" />}
                    </div>
                    <div className="trophy-plaque">
                      <TrophyPlaqueName name={e.name} />
                      <span className="trophy-meta mono">{e.number}{e.rarity ? ` · ${e.rarity}` : ''}</span>
                      <strong className="trophy-val mono">{money(e.value)}</strong>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'ledger' && (
        <div className="ledger-stack">
          <section className="panel">
            <h2>Recent Pickups</h2>
            <div className="table">
              {recent.map(({ card, col, at }) => (
                <button key={`${col.id}-${card.id}`} className="row row-as-btn" onClick={() => go(`/card/${encodeURIComponent(card.name)}`)}>
                  <div className="row-main">
                    <span className="row-name">{card.name}</span>
                    <span className="row-sub"><span className="mono">{numberFor(card, col)}</span><span className="chip">{col.name}</span></span>
                  </div>
                  <span className="muted small">{new Date(at).toLocaleDateString()}</span>
                </button>
              ))}
              {!recent.length && <div className="empty">Nothing marked yet.</div>}
            </div>
          </section>

          <section className="panel">
            <h2>Biggest Daily Movers {mv.since && <span className="muted small">since {mv.since}</span>}</h2>
            {!mv.since ? <p className="muted small">Daily movers show after a second day of price history (prices are captured once a day).</p> : (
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

          {basisMovers.length > 0 && (
            <section className="panel">
              <h2>Paid / Basis vs Market</h2>
              <div className="table">
                {basisMovers.map((m) => (
                  <button key={m.key} className="row row-as-btn" onClick={() => go(`/card/${encodeURIComponent(m.name)}`)}>
                    <div className="row-main">
                      <span className="row-name">{m.name}</span>
                      <span className="row-sub mono">{m.number} · {money(m.paid)} → {money(m.now)} · {m.colName}</span>
                    </div>
                    <span className={`price mono ${m.diff >= 0 ? 'ok' : 'warn'}`}>{m.diff >= 0 ? '+' : ''}{money(m.diff)}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
