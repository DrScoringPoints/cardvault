import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs module shared with the snapshot script
import { addDay, badPullReason, currentPrices, valueAt } from '../scripts/price-history.mjs';

type Row = [number, { number: string; rarity: string; price: number | null; price1st?: number | null; priceLe?: number | null }];

function snap(fetchedAt: string, rows: Row[], groups = 1): any {
  const g: any = {};
  for (let i = 0; i < groups; i++) g[String(i + 1)] = { code: 'G' + i, printings: i === 0 ? rows : rows.map(([s, r]) => [s, { ...r, number: r.number + 'X' + i }]) };
  return { fetchedAt, format: 3, groups: g };
}

const base: Row[] = [
  [1, { number: 'LOB-001', rarity: 'Ultra Rare', price: 10, price1st: 20, priceLe: null }],
  [2, { number: 'LOB-002', rarity: 'Common', price: 1, price1st: null, priceLe: null }],
  [3, { number: 'CT05-EN001', rarity: 'Secret Rare', price: null, price1st: null, priceLe: 30 }],
];

describe('daily price history', () => {
  it('starts empty and records the first day without inventing earlier days', () => {
    const h = addDay(undefined, snap('2026-12-29T21:00:00Z', base), '2026-12-29');
    expect(h.days).toEqual(['2026-12-29']);
    expect(h.series['LOB-001|ultrarare|u']).toEqual([0, 10]);
    expect(h.series['LOB-001|ultrarare|1']).toEqual([0, 20]);
    expect(h.series['CT05-EN001|secretrare|l']).toEqual([0, 30]);
    expect(h.series['CT05-EN001|secretrare|u']).toBeUndefined(); // no market price: stays unpriced
  });

  it('stores changes only', () => {
    let h = addDay(undefined, snap('a', base), '2026-12-29');
    h = addDay(h, snap('b', base), '2026-12-30');
    expect(h.series['LOB-001|ultrarare|u']).toEqual([0, 10]);
    const moved: Row[] = [[1, { ...base[0][1], price: 12.5 }], base[1], base[2]];
    h = addDay(h, snap('c', moved), '2026-12-31');
    expect(h.days).toEqual(['2026-12-29', '2026-12-30', '2026-12-31']);
    expect(h.series['LOB-001|ultrarare|u']).toEqual([0, 10, 2, 12.5]);
  });

  it('records a lost price as null, never a made-up price', () => {
    let h = addDay(undefined, snap('a', base), '2026-12-29');
    const gone: Row[] = [[1, { ...base[0][1], price: null }], base[1], base[2]];
    h = addDay(h, snap('b', gone), '2026-12-30');
    expect(h.series['LOB-001|ultrarare|u']).toEqual([0, 10, 1, null]);
  });

  it('same-day re-run replaces that day; an older day never rewrites history', () => {
    let h = addDay(undefined, snap('a', base), '2026-12-29');
    const moved: Row[] = [[1, { ...base[0][1], price: 11 }], base[1], base[2]];
    h = addDay(h, snap('b', moved), '2026-12-29');
    expect(h.days).toEqual(['2026-12-29']);
    expect(h.series['LOB-001|ultrarare|u']).toEqual([0, 11]);
    const back = addDay(h, snap('c', base), '2026-12-28');
    expect(back.days).toEqual(['2026-12-29']);
    expect(back.series['LOB-001|ultrarare|u']).toEqual([0, 11]);
  });

  it('keeps about 90 days and carries the value at the cut', () => {
    let h = addDay(undefined, snap('a', base), '2026-01-01');
    const moved: Row[] = [[1, { ...base[0][1], price: 15 }], base[1], base[2]];
    for (let i = 1; i <= 120; i++) {
      const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      h = addDay(h, snap('x', i >= 10 ? moved : base), d);
    }
    expect(h.days.length).toBe(90);
    expect(h.series['LOB-001|ultrarare|u']).toEqual([0, 15]);
    expect(valueAt(h.series['LOB-002|common|u'], 89)).toBe(1);
  });

  it('history keys follow the price index pick (lower Unlimited price when a number is in two groups)', () => {
    const s = snap('a', base, 1);
    s.groups['2'] = { code: 'B', printings: [[1, { number: 'LOB-001', rarity: 'Ultra Rare', price: 8 }]] };
    expect(currentPrices(s).get('LOB-001|ultrarare|u')).toBe(8);
  });
});

describe('bad daily pull', () => {
  const prev = snap('a', base, 100);
  it('accepts a normal pull', () => {
    expect(badPullReason(snap('b', base, 100), prev)).toBeNull();
  });
  it('rejects empty, partial and far smaller pulls', () => {
    expect(badPullReason({ fetchedAt: 'b', groups: {} }, prev)).toBeTruthy();
    expect(badPullReason(null, prev)).toBeTruthy();
    expect(badPullReason(snap('b', base, 50), prev)).toMatch(/groups fell/);
    const unpriced = base.map(([s, r]) => [s, { ...r, price: null, price1st: null, priceLe: null }] as Row);
    expect(badPullReason(snap('b', unpriced, 100), prev)).toMatch(/priced fell/);
    const missing = { ...snap('b', base, 100), index: Array.from({ length: 120 }, (_, i) => ({ id: i, name: 'n', abbreviation: '' })) };
    expect(badPullReason(missing, prev)).toMatch(/groups downloaded/);
  });
});

