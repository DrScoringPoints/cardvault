import { describe, expect, it } from 'vitest';
import { addCopyOfRarity, addOwnedRarity, liveExtras, patchExtraRarity, removeExtraRarity, rowOwnsRarity } from '../src/lib/extra-owned';
import { reducer } from '../src/lib/useStore';
import { emptyData, type AppData, type Card, type CardPrinting, type Collection } from '../src/lib/types';
import { ownedEntries } from '../src/lib/stats';
import { computeStats } from '../src/lib/stats';
import { mergeAppData } from '../src/lib/sync';
import { parseBackup } from '../src/lib/backup';
import { dropAzRowsInSets } from '../src/lib/binder-dedupe';
import { scanVersions, scanTargets } from '../src/lib/scan-flow';

const CR: CardPrinting = { id: "VASM-EN008|collector's rare", label: 'Valiant Smashers', number: 'VASM-EN008', rarity: "Collector's Rare", price: 16.49 };
const RARE: CardPrinting = { id: 'VASM-EN008|rare', label: 'Valiant Smashers', number: 'VASM-EN008', rarity: 'Rare', price: 0.26 };
// His VASM-EN008 Collector's Rare mark: NM, x1, basis $16.49, added Dec 9.
const devin = (): Card => ({
  id: 'vs:0', number: 'VASM-EN008', name: 'Mementomictlan', rarity: "Collector's Rare", price: 16.49, owned: true,
  ownedPrinting: "VASM-EN008|collector's rare", qty: 1, basis: 16.49, addedAt: '2026-12-09T19:00:00.000Z', printings: [CR, RARE],
});
const setCol = (cards: Card[]): Collection => ({ id: 'vs', name: 'Valiant Smashers', kind: 'set', source: 'x', setCode: 'VASM', cardsLoaded: true, cards });
const st = (cols: Collection[]) => ({ data: { ...emptyData(), collections: cols }, loaded: true } as unknown as Parameters<typeof reducer>[0]);

describe('several rarities of one set code owned separately (1.0.5.8)', () => {
  it('adding Rare next to an owned Collector\'s Rare leaves the Collector\'s Rare mark exactly as it was', () => {
    const before = devin();
    const after = addOwnedRarity(before, setCol([before]), RARE, '2026-12-10T01:00:00.000Z');
    const { extraOwned, ...primary } = after;
    expect(primary).toEqual(before);
    expect(extraOwned).toHaveLength(1);
    expect(extraOwned![0]).toMatchObject({ ownedPrinting: 'VASM-EN008|rare', basis: 0.26 });
    expect(rowOwnsRarity(after, CR.id)).toBe(true);
    expect(rowOwnsRarity(after, RARE.id)).toBe(true);
  });

  it('a row that was never owned takes the tapped rarity in its own fields, as before', () => {
    const c: Card = { id: 'vs:0', number: 'VASM-EN008', name: 'Mementomictlan', rarity: "Collector's Rare", price: 16.49, owned: false, printings: [CR, RARE] };
    const after = addOwnedRarity(c, setCol([c]), RARE, 'T');
    expect(after.owned).toBe(true);
    expect(after.ownedPrinting).toBe('VASM-EN008|rare');
    expect(after.extraOwned).toBeUndefined();
  });

  it('an unchecked row keeps its saved primary rarity: tapping the other rarity adds an extra, tapping the same one re-checks', () => {
    const c = { ...devin(), owned: false, ownedUpdatedAt: '2026-12-09T20:00:00.000Z' };
    const other = addOwnedRarity(c, setCol([c]), RARE, 'T2');
    expect(other.owned).toBe(false);
    expect(other.ownedPrinting).toBe("VASM-EN008|collector's rare");
    expect(liveExtras(other).map((e) => e.ownedPrinting)).toEqual(['VASM-EN008|rare']);
    const same = addOwnedRarity(c, setCol([c]), CR, 'T2');
    expect(same.owned).toBe(true);
    expect(same.basis).toBe(16.49);
  });

  it('each extra rarity has its own condition, copies, paid and date; removing it leaves a tombstone', () => {
    let c = addOwnedRarity(devin(), setCol([]), RARE, 'T');
    c = patchExtraRarity(c, setCol([]), RARE.id, { condition: 'LP', qty: 2, paid: 1 }, 'T2');
    expect(liveExtras(c)[0]).toMatchObject({ condition: 'LP', qty: 2, paid: 1, basis: 2 });
    expect(c.basis).toBe(16.49);
    c = removeExtraRarity(c, RARE.id, 'T3');
    expect(liveExtras(c)).toHaveLength(0);
    expect(c.extraOwned![0].deleted).toBe(true);
    expect(c.owned).toBe(true);
  });

  it('a copy of an owned rarity: primary or extra', () => {
    const c = addCopyOfRarity(devin(), setCol([]), CR.id, 'T');
    expect(c.qty).toBe(2);
    expect(c.basis).toBe(32.98);
    let e = addOwnedRarity(devin(), setCol([]), RARE, 'T');
    e = addCopyOfRarity(e, setCol([]), RARE.id, 'T2');
    expect(liveExtras(e)[0].qty).toBe(2);
    expect(e.qty).toBe(1);
  });

  it('vc64: the reducer switches the owned rarity with addRarity on a plain set row, and restoreCard (Undo) puts the row back', () => {
    const col = setCol([devin()]);
    const added = reducer(st([col]), { type: 'setOwnedPrinting', collectionId: 'vs', cardId: 'vs:0', rowKey: 'vasm-en008|mementomictlan', printingId: RARE.id, printing: RARE, addRarity: true });
    const card = (added.data as AppData).collections[0].cards[0];
    expect(liveExtras(card)).toHaveLength(0);
    expect(card.ownedPrinting).toBe(RARE.id);
    expect(card.owned).toBe(true);
    const undone = reducer(added, { type: 'restoreCard', collectionId: 'vs', cardId: 'vs:0', rowKey: 'vasm-en008|mementomictlan', card: devin() });
    expect((undone.data as AppData).collections[0].cards[0]).toEqual(devin());
  });
});

describe('counts and value with extra rarities', () => {
  it('completion counts the row once; portfolio counts each owned rarity separately', () => {
    const c = addOwnedRarity(devin(), setCol([]), RARE, 'T');
    const col = setCol([c, { id: 'vs:1', number: 'VASM-EN009', name: 'Other', rarity: 'Common', price: 1, owned: false }]);
    expect(computeStats(col.cards).owned).toBe(1);
    const entries = ownedEntries([col]);
    expect(entries.map((e) => e.rarity.toLowerCase()).sort()).toEqual(["collector's rare", 'rare']);
    expect(entries.find((e) => e.rarity.toLowerCase() === "collector's rare")!.basis).toBe(16.49);
  });
});

describe('sync and backup keep extra rarities', () => {
  it('two devices each add a different extra rarity: both survive the merge', () => {
    const base = devin();
    const a = { ...base, extraOwned: [{ ownedPrinting: 'VASM-EN008|rare', updatedAt: 'T1' }] };
    const b = { ...base, extraOwned: [{ ownedPrinting: 'VASM-EN008|ultra rare', updatedAt: 'T2' }] };
    const merged = mergeAppData({ ...emptyData(), collections: [setCol([a])] }, { ...emptyData(), collections: [setCol([b])] });
    expect(merged.collections[0].cards[0].extraOwned!.map((e) => e.ownedPrinting).sort()).toEqual(['VASM-EN008|rare', 'VASM-EN008|ultra rare']);
    expect(merged.collections[0].cards[0].basis).toBe(16.49);
  });
  it('a removal (tombstone) on one side is not revived by an older copy', () => {
    const base = devin();
    const a = { ...base, extraOwned: [{ ownedPrinting: 'VASM-EN008|rare', updatedAt: 'T5', deleted: true }] };
    const b = { ...base, extraOwned: [{ ownedPrinting: 'VASM-EN008|rare', updatedAt: 'T1' }] };
    const merged = mergeAppData({ ...emptyData(), collections: [setCol([a])] }, { ...emptyData(), collections: [setCol([b])] });
    expect(liveExtras(merged.collections[0].cards[0])).toHaveLength(0);
  });
  it('backup round-trips extra rarities', () => {
    const c = addOwnedRarity(devin(), setCol([]), RARE, 'T');
    const data = { ...emptyData(), collections: [setCol([c])] };
    const back = parseBackup(JSON.parse(JSON.stringify(data)));
    expect(back.collections[0].cards[0].extraOwned).toEqual(c.extraOwned);
  });
});

describe('A-Z rule with extra rarities', () => {
  it('an owned A-Z row in a different rarity from the set row becomes an extra owned rarity there', () => {
    const az: Collection = { id: 'az', name: 'Special Binder (A-Z)', kind: 'binder', source: 'x', cards: [{ id: 'az:0', number: 'VASM-EN008', name: 'Mementomictlan', rarity: 'Rare', price: 0.26, owned: true, condition: 'LP', qty: 2 }] };
    const { data, report } = dropAzRowsInSets({ collections: [setCol([devin()]), az] }, 'T');
    expect(report[0].action).toBe('moved');
    expect(data.collections[1].cards).toHaveLength(0);
    const set = data.collections[0].cards[0];
    expect(set.basis).toBe(16.49);
    expect(liveExtras(set)[0]).toMatchObject({ ownedPrinting: 'VASM-EN008|rare', condition: 'LP', qty: 2 });
  });
});

describe('scan versions', () => {
  it('lists each rarity of the scanned code once, Extended Art included, and finds the rows that can take it', () => {
    const ps = [
      { setName: 'Valiant Smashers', setCode: 'VASM-EN008', rarity: "Collector's Rare", price: 16.49 },
      { setName: 'Valiant Smashers', setCode: 'VASM-EN008', rarity: 'Rare', price: 0.26 },
      { setName: '25th Anniversary Tin', setCode: 'MP24-EN298', rarity: 'Ultra Rare', price: 1 },
    ];
    expect(scanVersions('VASM-EN008', ps).map((v) => v.rarity)).toEqual(["Collector's Rare", 'Rare']);
    const ea = [{ setName: 'M', setCode: 'MAMS-EN007', rarity: 'Ultra Rare', price: 1 }, { setName: 'M', setCode: 'MAMS-EN007', rarity: 'Ultra Rare (Extended Art)', price: 34 }];
    expect(scanVersions('MAMS-EN007', ea)).toHaveLength(2);
    expect(scanTargets('Mementomictlan', 'VASM-EN008', [setCol([devin()])])).toHaveLength(1);
    expect(scanTargets('Mementomictlan', 'MP24-EN298', [setCol([devin()])])).toHaveLength(0);
  });
});
