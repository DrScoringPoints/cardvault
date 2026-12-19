import { describe, expect, it } from 'vitest';
import { dropAzRowsInSets, SPECIAL_BINDER_ID } from '../src/lib/binder-dedupe';
import { recoverWipedBinders, repairBinders } from '../src/lib/binder-recovery';
import { emptyData, type AppData, type Card, type Collection } from '../src/lib/types';

function makeCard(i: number, prefix: string, owned = false): Card {
  return {
    id: `${prefix}-${i}`,
    name: `Card ${prefix} ${i}`,
    number: `${prefix}-EN${String(i).padStart(3, '0')}`,
    set: `Set ${prefix}`,
    rarity: 'Common',
    price: 0.25,
    owned,
  };
}

describe('1.0.5.16 startup freeze / O(N*M) regression', () => {
  it('dropAzRowsInSets handles 1,200 A-Z rows across 150 loaded sets (15,000 cards) in < 200ms', () => {
    const sets: Collection[] = [];
    for (let s = 0; s < 150; s++) {
      const prefix = `S${String(s).padStart(3, '0')}`;
      const cards: Card[] = [];
      for (let c = 0; c < 100; c++) cards.push(makeCard(c, prefix, false));
      sets.push({
        id: `set-${s}`,
        name: `Set ${prefix}`,
        setCode: prefix,
        kind: 'set',
        source: 'manual',
        cardsLoaded: true,
        cards,
        updatedAt: '2026-12-19T00:00:00Z',
      });
    }
    const azCards: Card[] = [];
    for (let i = 0; i < 1195; i++) azCards.push(makeCard(i, 'AZZZ', false));
    // 5 real overlaps with loaded sets (3 unowned -> dropped, 2 owned -> moved)
    azCards.push(makeCard(10, 'S000', false));
    azCards.push(makeCard(20, 'S075', false));
    azCards.push(makeCard(30, 'S149', false));
    azCards.push(makeCard(40, 'S010', true));
    azCards.push(makeCard(50, 'S120', true));

    const az: Collection = {
      id: SPECIAL_BINDER_ID,
      name: 'Special Binder (A-Z)',
      kind: 'binder',
      source: 'manual',
      cards: azCards,
      updatedAt: '2026-12-19T00:00:00Z',
    };
    const data: AppData = { ...emptyData(), collections: [az, ...sets] };

    const t0 = performance.now();
    const res = dropAzRowsInSets(data, '2026-12-19T12:00:00Z');
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(200);
    expect(res.report.filter((r) => r.action === 'dropped')).toHaveLength(3);
    expect(res.report.filter((r) => r.action === 'moved')).toHaveLength(2);
    const outAz = res.data.collections.find((c) => c.id === SPECIAL_BINDER_ID)!;
    expect(outAz.cards).toHaveLength(1195);
    expect(res.data.collections.find((c) => c.id === 'set-10')!.cards[40].owned).toBe(true);
    expect(res.data.collections.find((c) => c.id === 'set-120')!.cards[50].owned).toBe(true);

    // Calling dropAzRowsInSets again with no overlaps is a fast no-op returning the same reference
    const res2 = dropAzRowsInSets(res.data, '2026-12-19T12:00:01Z');
    expect(res2.data).toBe(res.data);
  });

  it('recoverWipedBinders and repairBinders are idempotent (never loop on reload/sync)', () => {
    const col: Collection = {
      id: 'cotd',
      name: 'Code of the Duelist',
      setCode: 'COTD',
      kind: 'set',
      source: 'manual',
      cards: [],
      updatedAt: '2026-12-19T00:00:00Z',
    };
    const wiped: AppData = { ...emptyData(), collections: [col], trunks: [] };
    const once = repairBinders(wiped);
    expect(once.trunks.length).toBeGreaterThan(0);
    expect(once.collections[0].trunk).toBe('Trunk Vol. 1');
    // Second call returns the exact same reference
    expect(recoverWipedBinders(once)).toBe(once);
    expect(repairBinders(once)).toBe(once);
  });
});
