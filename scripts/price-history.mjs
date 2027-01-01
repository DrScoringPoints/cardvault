/**
 * Rolling TCGplayer market price history for the CardVault price snapshot (public/tcgcsv-prices.json).
 * Shared by scripts/refresh-reprint-prices.mjs and the tests. The app reads the same shape (src/lib/price-history.ts).
 *
 * Shape (compact, changes only):
 *   Published files use the compact v2 encoding in price-history-codec.mjs. Decoded shape:
 *   history: {
 *     v: 1,
 *     days: ["2026-12-29", ...],                  // UTC days a good daily pull was recorded, oldest first, at most KEEP_DAYS
 *     series: { "<NUMBER>|<norm rarity>|<ed>": [dayIndex, price, dayIndex, price, ...] }
 *   }
 * A series starts on the first recorded day the printing had a price (or the first day it got one) and adds a pair
 * only when the price changes. A price that disappears is recorded as null (never invented). ed: u = Unlimited
 * (the snapshot's "price"), 1 = 1st Edition ("price1st"), l = Limited Edition ("priceLe").
 * Keys follow the app's price index: exact number + rarity; a reprint-family group wins, else the lower Unlimited price.
 */

import { decodeHistory, encodeHistory } from './price-history-codec.mjs';
import { addGroupPrices } from './price-history-groups.mjs';
export { decodeHistory, encodeHistory };

export const KEEP_DAYS = 90;
export const EDITIONS = [['u', 'price'], ['1', 'price1st'], ['l', 'priceLe']];

export function normRarity(r) {
  const n = String(r ?? '').toLowerCase().replace(/[^a-z]/g, '');
  return n === 'shortprint' || n === 'supershortprint' ? 'common' : n;
}

export function seriesKey(number, rarity, ed) {
  return String(number).toUpperCase() + '|' + normRarity(rarity) + '|' + ed;
}

const cents = (n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null);

/** Current price of every exact number + rarity + edition, using the same pick as src/lib/tcgcsv.ts buildPriceIndex. */
export function currentPrices(snap) {
  const groups = Object.values(snap?.groups ?? {}).sort((a, b) => Number(!a.printingId) - Number(!b.printingId));
  const chosen = new Map(); // NUMBER|normRarity -> { rec, family }
  for (const g of groups) {
    for (const [, rec] of g.printings ?? []) {
      const k = rec.number.toUpperCase() + '|' + normRarity(rec.rarity);
      const prev = chosen.get(k);
      if (!prev) chosen.set(k, { rec, family: !!g.printingId });
      else if (!prev.family && rec.price != null && (prev.rec.price == null || rec.price < prev.rec.price)) chosen.set(k, { rec, family: !!g.printingId });
      else if (g.printingId && prev.rec === rec) prev.family = true;
    }
  }
  const out = new Map();
  for (const [k, { rec }] of chosen) {
    for (const [ed, field] of EDITIONS) out.set(k + '|' + ed, cents(rec[field]));
  }
  return out;
}

/** Value of a flat series at day index d (null before its first point or when unpriced). */
export function valueAt(flat, d) {
  let v = null;
  for (let i = 0; i < (flat?.length ?? 0); i += 2) {
    if (flat[i] > d) break;
    v = flat[i + 1];
  }
  return v;
}

export function isHistory(h) {
  return !!h && Array.isArray(h.days) && !!h.series && typeof h.series === 'object';
}

/**
 * Add today's prices to the previous history. prev may be missing (history starts empty today).
 * day: "YYYY-MM-DD" (UTC). A day already recorded as the newest day is replaced by today's values (same-day re-run).
 * A day older than the newest recorded day is ignored (history never goes backwards).
 * Days KEEP_DAYS or more before the newest day are dropped; each series keeps its value at the cut as its first point.
 */
export function addDay(prev, snap, day) {
  const h = prev == null ? { v: 1, days: [], series: {} } : decodeHistory(prev);
  let days = [...h.days];
  const series = {};
  for (const [k, flat] of Object.entries(h.series)) series[k] = [...flat];

  if (days.length && day < days[days.length - 1]) return { v: 1, days, series };
  if (days.length && days[days.length - 1] === day) {
    const idx = days.length - 1;
    for (const k of Object.keys(series)) {
      const f = series[k];
      while (f.length && f[f.length - 2] === idx) f.length -= 2;
    }
  } else {
    days.push(day);
  }
  const today = days.length - 1;
  const now = addGroupPrices(currentPrices(snap), snap, series);
  const keys = new Set([...Object.keys(series), ...now.keys()]);
  for (const k of keys) {
    const f = series[k] ?? [];
    const cur = now.has(k) ? now.get(k) : null;
    const last = f.length ? f[f.length - 1] : null;
    if (cur === last) { if (f.length) series[k] = f; continue; }
    if (cur == null && !f.length) continue; // never priced: nothing to record
    f.push(today, cur);
    series[k] = f;
  }

  const newest = Date.parse(days[days.length - 1] + 'T00:00:00Z');
  let cut = 0;
  while (cut < days.length - 1 && (newest - Date.parse(days[cut] + 'T00:00:00Z')) / 86400000 >= KEEP_DAYS) cut++;
  if (cut > 0) {
    const next = {};
    for (const [k, f] of Object.entries(series)) {
      const out = [];
      const hadBefore = f.some((v, i) => i % 2 === 0 && v <= cut);
      if (hadBefore) out.push(0, valueAt(f, cut));
      for (let i = 0; i < f.length; i += 2) if (f[i] > cut) out.push(f[i] - cut, f[i + 1]);
      if (out.length >= 4 && out[0] === 0 && out[1] === out[3]) out.splice(2, 2);
      if (out.length) next[k] = out;
    }
    days = days.slice(cut);
    for (const k of Object.keys(series)) delete series[k];
    Object.assign(series, next);
  }
  for (const k of Object.keys(series)) if (!series[k].length) delete series[k];
  return { v: 1, days, series };
}

/** Counts used to reject a bad daily pull. */
export function snapshotCounts(snap) {
  let rows = 0, priced = 0;
  for (const g of Object.values(snap?.groups ?? {})) {
    for (const [, r] of g.printings ?? []) {
      rows++;
      if (r.price != null || r.price1st != null || r.priceLe != null) priced++;
    }
  }
  const omitted = Array.isArray(snap?.omittedEmptyGroups) ? snap.omittedEmptyGroups.length : 0;
  return { groups: Object.keys(snap?.groups ?? {}).length + omitted, index: (snap?.index ?? []).length, rows, priced };
}

/**
 * Why a new pull must not replace the previous file, or null when it is fine.
 * Rejects: no groups, missing groups vs the group list, far fewer groups / rows / priced rows than last time (< 90%).
 */
export function badPullReason(next, prev) {
  if (!next || typeof next !== 'object' || !next.groups || typeof next.groups !== 'object') return 'no groups in the new pull';
  const n = snapshotCounts(next);
  if (!n.groups || !n.rows) return 'the new pull is empty';
  if (n.index && n.groups < n.index * 0.98) return 'only ' + n.groups + ' of ' + n.index + ' groups downloaded';
  if (prev?.groups) {
    const p = snapshotCounts(prev);
    for (const k of ['groups', 'rows', 'priced']) {
      if (p[k] > 0 && n[k] < p[k] * 0.9) return k + ' fell from ' + p[k] + ' to ' + n[k];
    }
  }
  return null;
}

const object = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/** Validate a complete snapshot. Legacy live files may omit history; a published new file may not. */
export function validateSnapshot(snap, { requireHistory = false } = {}) {
  if (!object(snap) || !object(snap.groups)) throw new Error('invalid price file: no groups');
  if (typeof snap.fetchedAt !== 'string' || !Number.isFinite(Date.parse(snap.fetchedAt))) throw new Error('invalid price file: bad date');
  if (snap.format !== undefined && snap.format !== 3) throw new Error('invalid price file: unknown format ' + snap.format);
  for (const g of Object.values(snap.groups)) {
    if (!object(g) || !Array.isArray(g.printings)) throw new Error('invalid price file: bad group');
    for (const row of g.printings) {
      if (!Array.isArray(row) || !object(row[1]) || typeof row[1].number !== 'string') throw new Error('invalid price file: bad printing');
      for (const f of ['price', 'price1st', 'priceLe']) {
        const v = row[1][f];
        if (v != null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) throw new Error('invalid price file: bad price');
      }
    }
  }
  const c = snapshotCounts(snap);
  if (!c.groups || !c.rows || !c.priced) throw new Error('invalid price file: empty');
  if (snap.history === undefined) {
    if (requireHistory) throw new Error('invalid price file: missing history');
    return null;
  }
  return decodeHistory(snap.history);
}

/** Reject losing any earlier day or value, except days removed by the rolling 90-day window. */
export function assertHistoryPreserved(previous, next) {
  const before = validateSnapshot(previous);
  const after = validateSnapshot(next, { requireHistory: true });
  const bad = badPullReason(next, previous);
  if (bad) throw new Error('bad price file: ' + bad);
  if (Date.parse(next.fetchedAt) < Date.parse(previous.fetchedAt)) throw new Error('price file is older than the previous one');
  if (!before) return;
  const newest = after.days[after.days.length - 1];
  const oldNewest = before.days[before.days.length - 1];
  if (newest < oldNewest) throw new Error('history goes backwards');
  const retained = before.days.filter((d) => (Date.parse(newest + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86400000 < KEEP_DAYS);
  const expected = [...retained, ...after.days.filter((d) => d > oldNewest)];
  if (JSON.stringify(after.days) !== JSON.stringify(expected)) throw new Error('price history lost days beyond the 90-day trim');

  const beforeIndex = new Map(before.days.map((d, i) => [d, i]));
  const afterIndex = new Map(after.days.map((d, i) => [d, i]));
  // A second update on the same UTC day replaces that day's values only.
  const compare = retained.filter((d) => !(d === oldNewest && d === newest));
  for (const [key, old] of Object.entries(before.series)) {
    const now = after.series[key] ?? [];
    let oi = 0, ni = 0, ov = null, nv = null;
    for (const d of compare) {
      const a = beforeIndex.get(d), b = afterIndex.get(d);
      while (oi < old.length && old[oi] <= a) { ov = old[oi + 1]; oi += 2; }
      while (ni < now.length && now[ni] <= b) { nv = now[ni + 1]; ni += 2; }
      if (ov !== nv) throw new Error('price history changed or lost ' + key + ' on ' + d);
    }
  }
}

export const MAX_PUBLISHED_PRICE = 1000000;

export function dropOverCapPrices(snap) {
  let dropped = 0;
  if (!snap || typeof snap !== 'object' || !snap.groups) return 0;
  for (const [gid, g] of Object.entries(snap.groups)) {
    if (!g || !Array.isArray(g.printings)) continue;
    for (const row of g.printings) {
      if (!Array.isArray(row) || !row[1] || typeof row[1] !== 'object') continue;
      for (const f of ['price', 'price1st', 'priceLe']) {
        const v = row[1][f];
        if (typeof v === 'number' && Number.isFinite(v) && v > MAX_PUBLISHED_PRICE) {
          console.log('dropped price over $1,000,000: group ' + gid + ' ' + (row[1].number || '') + ' ' + f + ' ' + v);
          delete row[1][f];
          dropped++;
        }
      }
    }
  }
  return dropped;
}
