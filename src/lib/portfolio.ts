import type { Collection, PriceMark, WorthSnapshot } from './types';
import { CONDITION_MULT, collectionWorth, ownedEntries, type OwnedEntry } from './stats';
import { numberFor, rarityFor } from './printings';

/** Local calendar day, YYYY-MM-DD. */
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dayMinus(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d - n));
}

/** Today's snapshot plus (once per day) a per-printing price mark for movers. Returns null when nothing changed. */
export function buildSnapshot(collections: Collection[], snapshots: WorthSnapshot[] = [], marks: PriceMark[] = [], now = new Date()) {
  const date = localDay(now);
  const w = collectionWorth(collections);
  const worth = r2(w.value);
  const entries = ownedEntries(collections);
  const prev = snapshots.find((s) => s.date === date);
  const snap: WorthSnapshot = { date, worth, owned: entries.length, at: now.toISOString(), basis: r2(w.basis), gain: r2(w.trackedValue - w.basis) };
  let mark: PriceMark | undefined;
  if (!marks.some((m) => m.date === date)) {
    const prices: Record<string, number> = {};
    for (const e of entries) if (e.unit != null && e.unit > 0) prices[e.markKey] = Math.round(e.unit * 100) / 100;
    if (Object.keys(prices).length) mark = { date, prices };
  }
  if (prev && prev.worth === worth && prev.owned === snap.owned && prev.basis === snap.basis && prev.gain === snap.gain && !mark) return null;
  return { snap, mark };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Gain/loss now (value of cards with a basis minus their basis). */
export function currentGain(collections: Collection[]) {
  const w = collectionWorth(collections);
  return { gain: w.trackedValue - w.basis, basis: w.basis, value: w.value, trackedValue: w.trackedValue, untracked: w.untracked };
}

/**
 * Change in gain/loss over a window: gain now minus gain on the latest snapshot on or before `days` ago.
 * Cards added in the window enter at basis = market, so additions add nothing; only price moves count.
 */
export function gainChange(snapshots: WorthSnapshot[], gainNow: number, days: number | null, today = localDay()) {
  const withGain = snapshots.filter((s) => s.gain != null);
  if (!withGain.length) return null;
  let base: WorthSnapshot | undefined;
  if (days == null) base = withGain[0];
  else {
    const cutoff = dayMinus(today, days);
    base = [...withGain].reverse().find((s) => s.date <= cutoff);
  }
  if (!base) return null;
  const diff = gainNow - base.gain!;
  return { since: base.date, diff, pct: base.worth > 0 ? (diff / base.worth) * 100 : null };
}

/** Days where cost basis went up (cards were added), for chart markers. */
export function additionDays(snapshots: WorthSnapshot[]): Set<string> {
  const out = new Set<string>();
  for (let i = 1; i < snapshots.length; i++) {
    const a = snapshots[i - 1].basis, b = snapshots[i].basis;
    if (a != null && b != null && b - a > 0.005) out.add(snapshots[i].date);
  }
  return out;
}

/** Change in worth vs the latest snapshot on or before `days` ago (or the first snapshot when days is null). */
export function worthChange(snapshots: WorthSnapshot[], current: number, days: number | null, today = localDay()) {
  if (!snapshots.length) return null;
  let base: WorthSnapshot | undefined;
  if (days == null) base = snapshots[0];
  else {
    const cutoff = dayMinus(today, days);
    base = [...snapshots].reverse().find((s) => s.date <= cutoff);
  }
  if (!base) return null;
  const diff = current - base.worth;
  return { since: base.date, diff, pct: base.worth > 0 ? (diff / base.worth) * 100 : null };
}

export function topCards(collections: Collection[], n = 10): OwnedEntry[] {
  return ownedEntries(collections).filter((e) => e.unit != null && e.unit > 0).sort((a, b) => b.value - a.value).slice(0, n);
}

export interface Mover { entry: OwnedEntry; was: number; now: number; diff: number; pct: number; since: string }

/** Price change per owned printing: live price vs the oldest price mark from an earlier day. */
export function movers(collections: Collection[], marks: PriceMark[] = [], today = localDay(), n = 10): { since: string | null; up: Mover[]; down: Mover[] } {
  const base = marks.filter((m) => m.date < today).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!base) return { since: null, up: [], down: [] };
  const list: Mover[] = [];
  for (const e of ownedEntries(collections)) {
    const was = base.prices[e.markKey];
    if (was == null || e.unit == null || e.unit <= 0) continue;
    const diff = e.unit - was;
    if (Math.abs(diff) < 0.01) continue;
    list.push({ entry: e, was, now: e.unit, diff, pct: was > 0 ? (diff / was) * 100 : 0, since: base.date });
  }
  return {
    since: base.date,
    up: list.filter((m) => m.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, n),
    down: list.filter((m) => m.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, n),
  };
}

export function recentlyAdded(collections: Collection[], n = 25) {
  return collections
    // Driven by the add date (first check, or the date Devin set); ties fall back to the last tick.
    .flatMap((col) => col.cards.filter((c) => c.owned && (c.addedAt || c.ownedUpdatedAt)).map((card) => ({ card, col, at: card.addedAt ?? card.ownedUpdatedAt! })))
    .sort((a, b) => b.at.localeCompare(a.at) || (b.card.ownedUpdatedAt ?? '').localeCompare(a.card.ownedUpdatedAt ?? ''))
    .slice(0, n);
}

/** Extras: every owned printing with qty above 1 (keeps one). */
export function tradeList(collections: Collection[]) {
  const rows = ownedEntries(collections).filter((e) => e.qty > 1).map((e) => {
    const extra = e.qty - 1;
    return { entry: e, extra, value: (e.unit ?? 0) * CONDITION_MULT[e.condition] * extra };
  }).sort((a, b) => b.value - a.value);
  return { rows, total: rows.reduce((s, r) => s + r.value, 0) };
}

export interface WantLine { name: string; number?: string; rarity?: string; note?: string }

/** Plain text a seller can read: one card per line. */
export function wantListText(title: string, lines: WantLine[]): string {
  const body = lines.map((l) => ['• ' + l.name, l.number, l.rarity, l.note].filter(Boolean).join(' — '));
  return [title, ...body].join('\n');
}

export function needLines(items: { card: Collection['cards'][number]; col: Collection }[]): WantLine[] {
  return items.map(({ card, col }) => ({ name: card.name, number: numberFor(card, col) || undefined, rarity: rarityFor(card, col) || undefined }));
}

export const CHART_RANGES = [
  { id: '1W' as const, days: 7 },
  { id: '1M' as const, days: 30 },
  { id: '3M' as const, days: 90 },
  { id: '1Y' as const, days: 365 },
  { id: 'All' as const, days: null },
];
export type ChartRangeId = (typeof CHART_RANGES)[number]['id'];

export interface ChartPoint { date: string; value: number }

/**
 * Real snapshot points in a range, plus today's live value. Never invents earlier days.
 * The latest point on or before the range start is kept as the baseline when we have one.
 */
export function chartSeries(
  snaps: WorthSnapshot[],
  mode: 'value' | 'gain',
  rangeDays: number | null,
  live: { date: string; value: number; gain: number },
): ChartPoint[] {
  const pick = (s: WorthSnapshot) => (mode === 'gain' ? s.gain : s.worth);
  const rows: ChartPoint[] = [];
  for (const s of snaps) {
    const v = pick(s);
    if (v == null) continue;
    if (s.date === live.date) continue;
    rows.push({ date: s.date, value: v });
  }
  rows.push({ date: live.date, value: mode === 'gain' ? live.gain : live.value });
  rows.sort((a, b) => a.date.localeCompare(b.date));
  if (rangeDays == null) return rows;
  const cutoff = dayMinus(live.date, rangeDays);
  const start = [...rows].reverse().find((p) => p.date <= cutoff);
  const rest = rows.filter((p) => p.date > cutoff);
  if (start) return [start, ...rest.filter((p) => p.date !== start.date)];
  return rest.length ? rest : rows.slice(-1);
}

export function chartChange(series: ChartPoint[]): { diff: number; pct: number | null; start: ChartPoint; end: ChartPoint } | null {
  if (!series.length) return null;
  const start = series[0], end = series[series.length - 1];
  const diff = end.value - start.value;
  const pct = start.value !== 0 ? (diff / Math.abs(start.value)) * 100 : null;
  return { diff, pct, start, end };
}

/** Today's live value vs the latest snapshot from an earlier day. No prior day → no change (not a made-up past). */
export function todayChange(
  snaps: WorthSnapshot[],
  live: { date: string; value: number; gain: number },
  mode: 'value' | 'gain',
): { diff: number; pct: number | null; since: string | null } {
  const prev = [...snaps].reverse().find((s) => s.date < live.date);
  if (!prev) return { diff: 0, pct: null, since: null };
  const base = mode === 'gain' ? prev.gain : prev.worth;
  if (base == null) return { diff: 0, pct: null, since: null };
  const cur = mode === 'gain' ? live.gain : live.value;
  const diff = cur - base;
  return { diff, pct: base !== 0 ? (diff / Math.abs(base)) * 100 : null, since: prev.date };
}

export function formatChartDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
