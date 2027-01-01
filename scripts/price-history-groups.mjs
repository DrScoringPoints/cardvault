/**
 * Separate history for printings whose exact number + rarity is listed in more than one TCGplayer group.
 * Keys: "<NUMBER>|<rarity>|<edition>@<group id>". The original number-only series stay for older apps.
 */
import { decodeHistory } from './price-history-codec.mjs';

const EDITIONS = [['u', 'price'], ['1', 'price1st'], ['l', 'priceLe']];
const norm = (r) => {
  const n = String(r ?? '').toLowerCase().replace(/[^a-z]/g, '');
  return n === 'shortprint' || n === 'supershortprint' ? 'common' : n;
};
const cents = (n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 1000000 ? Math.round(n * 100) / 100 || null : null);

export const GROUP_HISTORY_VERSION = 1;

function collect(snap) {
  const out = new Map();
  for (const [gid, g] of Object.entries(snap?.groups ?? {})) {
    for (const [, rec] of g.printings ?? []) {
      const base = String(rec.number).toUpperCase() + '|' + norm(rec.rarity);
      let m = out.get(base);
      if (!m) out.set(base, m = new Map());
      if (!m.has(gid)) m.set(gid, [cents(rec.price), cents(rec.price1st), cents(rec.priceLe)]);
    }
  }
  return out;
}

function trackedBases(series) {
  const out = new Set();
  for (const k of Object.keys(series ?? {})) {
    const at = k.lastIndexOf('@');
    if (at >= 0) out.add(k.slice(0, k.lastIndexOf('|')));
  }
  return out;
}

/** Add today's per-group prices. Once a printing is tracked by group, keep tracking it. */
export function addGroupPrices(now, snap, previousSeries) {
  const tracked = trackedBases(previousSeries);
  for (const [base, groups] of collect(snap)) {
    if (groups.size < 2 && !tracked.has(base)) continue;
    for (const [gid, values] of groups) {
      EDITIONS.forEach(([ed], i) => now.set(base + '|' + ed + '@' + gid, values[i]));
    }
  }
  return now;
}

export function snapshotHistoryDay(s) {
  const days = s?.history?.days;
  return Array.isArray(days) && days.length ? days[days.length - 1] : (s?.tcgcsvUpdated?.slice(0, 10) ?? null);
}

/** Keep only what backfill needs from one saved snapshot. */
export function compactGroupSnapshot(s) {
  return { day: snapshotHistoryDay(s), groups: collect(s) };
}

/**
 * Rebuild per-group series from saved daily snapshots. Existing group series are never changed,
 * and the older number-only series are left exactly as they were.
 */
export function backfillGroupHistory(history, snapshots) {
  const h = decodeHistory(history);
  const byDay = new Map();
  for (const s of snapshots) {
    if (!s) continue;
    const c = s.groups instanceof Map ? s : compactGroupSnapshot(s);
    if (c.day && h.days.includes(c.day)) byDay.set(c.day, c.groups);
  }
  const shared = trackedBases(h.series);
  const current = h.days.map((d) => byDay.get(d)).filter(Boolean);
  for (const groups of current) {
    for (const [base, m] of groups) if (m.size > 1) shared.add(base);
  }
  const added = {};
  h.days.forEach((day, i) => {
    const groups = byDay.get(day);
    for (const base of shared) {
      const m = groups?.get(base);
      if (m) {
        for (const [gid, values] of m) {
          EDITIONS.forEach(([ed], e) => {
            const key = base + '|' + ed + '@' + gid;
            if (h.series[key]) return;
            const v = values[e];
            const f = added[key] ?? [];
            const last = f.length ? f[f.length - 1] : null;
            if (v !== last) {
              f.push(i, v);
              added[key] = f;
            }
          });
        }
      }
    }
    // A group or edition missing on a saved day has no price that day.
    for (const [key, f] of Object.entries(added)) {
      if (!f.length || f[f.length - 1] == null) continue;
      if (f[f.length - 2] === i) continue;
      const at = key.lastIndexOf('@');
      const gid = key.slice(at + 1);
      const bar = key.lastIndexOf('|');
      const base = key.slice(0, bar);
      const ed = key.slice(bar + 1, at);
      const v = groups?.get(base)?.get(gid)?.[EDITIONS.findIndex(([e]) => e === ed)] ?? null;
      if (v == null) f.push(i, null);
    }
  });
  Object.assign(h.series, added);
  return h;
}
