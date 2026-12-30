/**
 * Published price history encoding.
 * v1: series["NUMBER|rarity|edition"] = [dayIndex, dollars, ...]
 * v2: grouped by set prefix and card number; rarity + edition are stored once in "kinds".
 *     data[prefix][number] = [[kindIndex, dayIndex, cents, dayIndex, cents, ...], ...]
 * Decoding always returns v1. No price or day is dropped.
 */
export function decodeHistory(h) {
  const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const fail = (why) => { throw new Error('invalid price history: ' + why); };
  if (!obj(h)) return fail('not an object');
  if (!Array.isArray(h.days) || !h.days.length) return fail('no days');
  for (let i = 0; i < h.days.length; i++) {
    const d = h.days[i];
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d + 'T00:00:00Z')) ||
        new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) !== d) return fail('bad day');
    if (i && d <= h.days[i - 1]) return fail('days out of order');
  }
  const series = {};
  const check = (f, cents) => {
    if (!Array.isArray(f) || !f.length || f.length % 2) return fail('bad series');
    const out = [];
    let last = -1;
    for (let i = 0; i < f.length; i += 2) {
      const d = f[i], p = f[i + 1];
      if (!Number.isInteger(d) || d <= last || d >= h.days.length) return fail('bad day index');
      if (p !== null && (typeof p !== 'number' || !Number.isFinite(p) || p <= 0 || (cents && !Number.isSafeInteger(p)))) return fail('bad price');
      last = d;
      out.push(d, p === null ? null : cents ? p / 100 : p);
    }
    return out;
  };
  const put = (k, v) => {
    if (Object.prototype.hasOwnProperty.call(series, k) || k === '__proto__') return fail('duplicate or unsafe series');
    series[k] = v;
  };
  if (h.v === 1 || h.v === undefined) {
    if (!obj(h.series)) return fail('no series');
    for (const [k, f] of Object.entries(h.series)) put(k, check(f, false));
  } else if (h.v === 2) {
    if (!Array.isArray(h.kinds) || !h.kinds.every((k) => typeof k === 'string') || !obj(h.data)) return fail('bad compact history');
    for (const [prefix, cards] of Object.entries(h.data)) {
      if (!obj(cards)) return fail('bad card group');
      for (const [number, rows] of Object.entries(cards)) {
        if (!Array.isArray(rows)) return fail('bad card');
        // prefix "~" is reserved for numbers without a hyphen.
        const full = prefix === '~' ? number : prefix + '-' + number;
        for (const row of rows) {
          if (!Array.isArray(row) || !Number.isInteger(row[0]) || row[0] < 0 || row[0] >= h.kinds.length) return fail('bad kind');
          put(full + '|' + h.kinds[row[0]], check(row.slice(1), true));
        }
      }
    }
  } else return fail('unknown version');
  if (!Object.keys(series).length) return fail('empty series');
  return { v: 1, days: [...h.days], series };
}

export function encodeHistory(input) {
  const h = decodeHistory(input);
  const keys = Object.keys(h.series);
  const kinds = [];
  const kindIds = new Map();
  const data = {};
  for (const k of keys) {
    const bar = k.indexOf('|');
    if (bar < 0) throw new Error('cannot compact history key: ' + k);
    const number = k.slice(0, bar), kind = k.slice(bar + 1);
    const dash = number.indexOf('-');
    const prefix = dash < 0 ? '~' : number.slice(0, dash);
    const rest = dash < 0 ? number : number.slice(dash + 1);
    if (prefix === '~' && dash >= 0) throw new Error('cannot compact history key: ' + k);
    if ([prefix, rest].includes('__proto__')) throw new Error('unsafe history key');
    if (!kindIds.has(kind)) { kindIds.set(kind, kinds.length); kinds.push(kind); }
    if (!Object.prototype.hasOwnProperty.call(data, prefix)) data[prefix] = {};
    if (!Object.prototype.hasOwnProperty.call(data[prefix], rest)) data[prefix][rest] = [];
    const flat = h.series[k];
    const row = [kindIds.get(kind)];
    for (let i = 0; i < flat.length; i += 2) {
      const p = flat[i + 1];
      const c = p === null ? null : Math.round(p * 100);
      if (c !== null && c / 100 !== p) throw new Error('history price is not whole cents');
      row.push(flat[i], c);
    }
    data[prefix][rest].push(row);
  }
  return { v: 2, days: [...h.days], kinds, data };
}
