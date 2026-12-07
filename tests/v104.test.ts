import { describe, expect, it } from 'vitest';
import { mergeAppData, mergeCards } from '../src/lib/sync';
import { tileProgress } from '../src/lib/stats';
import { exactSetMatch, shouldSearchCardNames } from '../src/lib/set-search';
import { reducer } from '../src/lib/useStore';
import type { AppData, Card, Collection } from '../src/lib/types';

const card = (p: Partial<Card> & Pick<Card, 'id' | 'name' | 'number'>): Card => ({
  rarity: 'Common', price: 1, owned: false, ...p,
});
const col = (p: Partial<Collection> & Pick<Collection, 'id' | 'name' | 'kind'>): Collection => ({
  source: 'test', cards: [], ...p,
});

function binderState(cols: Collection[]): Parameters<typeof reducer>[0] {
  return { data: { version: 1, trunks: [], updatedAt: 'x', collections: cols } as AppData, loaded: true, notice: null };
}
type A = Parameters<typeof reducer>[1];

describe('Personal Binder add and remove', () => {
  it('adds a new card as owned with today addedAt and market basis, only on that binder', () => {
    const binder = col({ id: 'pb', name: 'Personal Binder', kind: 'binder', cards: [] });
    const set = col({
      id: 'lob', name: 'Legend of Blue Eyes', kind: 'set',
      cards: [card({ id: 's1', name: 'Dark Magician', number: 'LOB-005', rarity: 'Ultra Rare', price: 20, owned: true })],
    });
    let s = binderState([binder, set]);
    s = reducer(s, { type: 'addCard', collectionId: 'pb', card: card({ id: 'n1', name: 'Dark Magician', number: 'LOB-005', rarity: 'Ultra Rare', price: 12, owned: true }) } as A);
    const added = s.data.collections[0].cards[0];
    expect(added).toMatchObject({ name: 'Dark Magician', number: 'LOB-005', owned: true });
    expect(added.addedAt).toBeTruthy();
    expect(added.basis).toBe(12);
    expect(s.data.collections[1].cards[0]).toMatchObject({ id: 's1', owned: true, price: 20 });
    expect(s.data.collections[1].cards).toHaveLength(1);
  });

  it('remove takes the card off the binder, keeps a tombstone, and leaves the same card in another collection', () => {
    const dm = card({ id: 'b1', name: 'Dark Magician', number: 'LOB-005', rarity: 'Ultra Rare', price: 12, owned: true, addedAt: 't0', basis: 12 });
    const binder = col({ id: 'pb', name: 'Personal Binder', kind: 'binder', cards: [dm, card({ id: 'b2', name: 'Kuriboh', number: 'MRD-077', owned: true })] });
    const set = col({ id: 'lob', name: 'Legend of Blue Eyes', kind: 'set', cards: [card({ id: 's1', name: 'Dark Magician', number: 'LOB-005', rarity: 'Ultra Rare', price: 20, owned: true })] });
    let s = binderState([binder, set]);
    s = reducer(s, { type: 'removeCard', collectionId: 'pb', cardId: 'b1' } as A);
    const pb = s.data.collections[0];
    expect(pb.cards.map((c) => c.name)).toEqual(['Kuriboh']);
    expect(pb.removed).toEqual([{ key: 'lob-005|dark magician', at: expect.any(String) }]);
    expect(s.data.collections[1].cards[0]).toMatchObject({ id: 's1', name: 'Dark Magician', owned: true });
  });

  it('a removal survives a sync from a peer that still has the card, and is not undone by a reload-shaped merge', () => {
    const dm = card({ id: 'b1', name: 'Dark Magician', number: 'LOB-005', owned: true, ownedUpdatedAt: '2026-12-01T00:00:00Z' });
    const before = col({ id: 'pb', name: 'Personal Binder', kind: 'binder', updatedAt: '2026-12-06T00:00:00Z', cards: [dm] });
    let s = binderState([before]);
    s = reducer(s, { type: 'removeCard', collectionId: 'pb', cardId: 'b1' } as A);
    const local = s.data;
    const remote: AppData = { version: 1, trunks: [], updatedAt: '2026-12-05T00:00:00Z', collections: [before] };
    const merged = mergeAppData(local, remote);
    expect(merged.collections[0].cards).toEqual([]);
    expect(merged.collections[0].removed?.[0].key).toBe('lob-005|dark magician');
    const [kept] = mergeCards([dm], [], local.collections[0].removed);
    expect(kept).toBeUndefined();
  });
});

describe('search nits', () => {
  it('always runs the name search for short single-word card names, not for a card number', () => {
    for (const q of ['Jinzo', 'Sangan', 'Exodia', 'Toon', 'Dark Magician', 'pot', 'red']) {
      expect(shouldSearchCardNames(q)).toBe(true);
    }
    expect(shouldSearchCardNames('BETB-EN001')).toBe(false);
    expect(shouldSearchCardNames('a')).toBe(false);
  });

  it('Enter jumps only on an exact set code, not a short-word prefix like pot or red', () => {
    const betb = col({ id: 'beyond-the-brave', name: 'Beyond the Brave', kind: 'set', setCode: 'BETB' });
    const potd = col({ id: 'power-of-the-duelist', name: 'Power of the Duelist', kind: 'set', setCode: 'POTD' });
    const retd = col({ id: 'return-of-the-duelist', name: 'Return of the Duelist', kind: 'set', setCode: 'REDU' });
    const promos = col({
      id: 'promos', name: 'Promo cards', kind: 'custom',
      cards: [card({ id: 'l1', name: 'Dark Magician', number: 'LART-EN001', owned: true })],
    });
    const list = [betb, potd, retd, promos];
    expect(exactSetMatch('BETB', list)?.id).toBe('beyond-the-brave');
    expect(exactSetMatch('betb', list)?.id).toBe('beyond-the-brave');
    expect(exactSetMatch('LART', list)?.id).toBe('promos');
    expect(exactSetMatch('BET', list)).toBeUndefined();
    expect(exactSetMatch('pot', list)).toBeUndefined();
    expect(exactSetMatch('red', list)).toBeUndefined();
    expect(exactSetMatch('Dark Magician', list)).toBeUndefined();
  });
});

describe('Spell Ruler tile count', () => {
  it('counts extra folded-in cards so 105 rows are 105, not the official 104', () => {
    const cards = [
      ...Array.from({ length: 104 }, (_, i) => card({ id: `s${i}`, name: `C${i}`, number: `SRL-${String(i).padStart(3, '0')}` })),
      card({ id: 'mrl', name: 'Beaver Warrior', number: 'MRL-E103', owned: true }),
    ];
    const t = tileProgress(col({ id: 'spell-ruler', name: 'Spell Ruler', kind: 'set', officialCount: 104, cardsLoaded: true, cards }));
    expect(t.countLabel).toBe('1 / 105 cards');
    expect(t.total).toBe(105);
    expect(t.pending).toBe(false);
  });
});

import { chartChange, chartSeries, todayChange } from '../src/lib/portfolio';
import type { WorthSnapshot } from '../src/lib/types';

const snap = (date: string, worth: number, gain: number): WorthSnapshot =>
  ({ date, worth, owned: 1, at: `${date}T12:00:00Z`, basis: worth - gain, gain });

describe('portfolio chart series', () => {
  const snaps = [snap('2026-11-01', 100, 0), snap('2026-11-15', 140, 22), snap('2026-12-01', 155, -3), snap('2026-12-05', 168, 10)];
  const live = { date: '2026-12-06', value: 175.5, gain: -12.5 };

  it('includes today and does not invent earlier days', () => {
    const all = chartSeries(snaps, 'value', null, live);
    expect(all.map((p) => p.date)).toEqual(['2026-11-01', '2026-11-15', '2026-12-01', '2026-12-05', '2026-12-06']);
    expect(all[all.length - 1].value).toBe(175.5);
    const week = chartSeries(snaps, 'value', 7, live);
    expect(week[0].date).toBe('2026-11-15'); // latest on or before 7 days ago (2026-11-29)
    expect(week.map((p) => p.date)).not.toContain('2026-11-01');
  });

  it('with only today, returns a single real point (no fake history)', () => {
    const one = chartSeries([], 'value', 7, live);
    expect(one).toEqual([{ date: '2026-12-06', value: 175.5 }]);
    expect(chartChange(one)?.diff).toBe(0);
  });

  it('colors follow the range change; todayChange uses the previous day only', () => {
    const series = chartSeries(snaps, 'value', null, live);
    const ch = chartChange(series)!;
    expect(ch.diff).toBeCloseTo(75.5);
    const day = todayChange(snaps, live, 'value');
    expect(day.since).toBe('2026-12-05');
    expect(day.diff).toBeCloseTo(7.5);
    expect(todayChange([], live, 'value')).toEqual({ diff: 0, pct: null, since: null });
  });
});
