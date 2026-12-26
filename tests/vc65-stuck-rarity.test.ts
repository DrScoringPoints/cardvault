import { describe, expect, it } from 'vitest';
import { chooseOwnedRarity, isStuckMultiRarity, liveExtras, markKeepBoth, ownedRarityCount, repairRowRarities, rowOwnsRarity, addOwnedRarity } from '../src/lib/extra-owned';
import { reducer } from '../src/lib/useStore';
import { emptyData, type AppData, type Card, type CardPrinting, type Collection } from '../src/lib/types';
import { mergeAppData } from '../src/lib/sync';
import { guardCollectionRows } from '../src/lib/catalog';
import { parseBackup } from '../src/lib/backup';

const RARE: CardPrinting = { id: 'GLVI-EN034|rare', label: 'Glorious Victors', number: 'GLVI-EN034', rarity: 'Rare', price: 0.21 };
const SR: CardPrinting = { id: 'GLVI-EN034|super rare', label: 'Glorious Victors', number: 'GLVI-EN034', rarity: 'Super Rare', price: 0.56 };
const KEY = 'glvi-en034|trirealm rift blaze';
const rare = (): Card => ({
  id: 'glorious-victors:41', number: 'GLVI-EN034', name: 'Trirealm Rift Blaze', rarity: 'Rare', price: 0.21, owned: true,
  ownedUpdatedAt: '2026-12-26T00:16:44.501Z', ownedPrinting: 'GLVI-EN034|rare', ownedEdition: 'unl', basis: 0.21, addedAt: '2026-12-26T00:16:44.501Z',
  printings: [RARE, SR],
});
const stuck = (): Card => ({ ...rare(), ownedUpdatedAt: '2026-12-26T00:43:24.969Z', extraOwned: [{ ownedPrinting: 'GLVI-EN034|super rare', addedAt: '2026-12-26T00:42:56.938Z', updatedAt: '2026-12-26T00:42:56.938Z', basis: 0.56 }] });
const col = (cards: Card[]): Collection => ({ id: 'glorious-victors', name: 'Glorious Victors', kind: 'set', source: 'x', setCode: 'GLVI', cardsLoaded: true, cards });
const st = (cols: Collection[]) => ({ data: { ...emptyData(), collections: cols }, loaded: true } as unknown as Parameters<typeof reducer>[0]);
type Act = Parameters<typeof reducer>[1];
const run = (c: Card, a: Partial<Act> & { type: string }) => (reducer(st([col([c])]), { collectionId: 'glorious-victors', cardId: c.id, rowKey: KEY, ...a } as Act).data as AppData).collections[0].cards[0];
const data = (c: Card): AppData => ({ ...emptyData(), collections: [col([c])] });
const row = (d: AppData) => d.collections.find((c) => c.id === 'glorious-victors')!.cards.find((x) => x.number === 'GLVI-EN034')!;

describe('vc65: stuck row hint', () => {
  it('his GLVI-EN034 (Rare owned + Super Rare extra) is stuck; a single-rarity row is not', () => {
    expect(ownedRarityCount(stuck())).toBe(2);
    expect(isStuckMultiRarity(col([]), stuck())).toBe(true);
    expect(isStuckMultiRarity(col([]), rare())).toBe(false);
  });
  it('primary unchecked with one owned extra is one rarity, not stuck', () => {
    const c: Card = { ...stuck(), owned: false };
    expect(ownedRarityCount(c)).toBe(1);
    expect(isStuckMultiRarity(col([]), c)).toBe(false);
  });
  it('Keep both on purpose is not stuck, and the mark survives backup and sync with a copy without it', () => {
    const both = run(rare(), { type: 'setOwnedPrinting', printingId: SR.id, printing: SR, keepBoth: true });
    expect(ownedRarityCount(both)).toBe(2);
    expect(isStuckMultiRarity(col([]), both)).toBe(false);
    const back = parseBackup(JSON.parse(JSON.stringify(data(both)))) as AppData;
    expect(isStuckMultiRarity(col([]), row(back))).toBe(false);
    const old = data({ ...stuck() });
    for (const m of [mergeAppData(data(both), old), mergeAppData(old, data(both))]) {
      expect(ownedRarityCount(row(m))).toBe(2);
      expect(isStuckMultiRarity(col([]), row(m))).toBe(false);
    }
  });
  it('Keep both on an already stuck row makes it intentional', () => {
    const both = run(stuck(), { type: 'setOwnedPrinting', printingId: SR.id, printing: SR, keepBoth: true });
    expect(isStuckMultiRarity(col([]), both)).toBe(false);
  });
});

describe('vc65: Keep only this one', () => {
  for (const p of [SR, RARE]) {
    it('stuck row, keep only ' + p.rarity + ': one owned rarity, holds through reload and sync both ways', () => {
      const before = data(stuck());
      const after = run(stuck(), { type: 'setOwnedPrinting', printingId: p.id, printing: p, addRarity: true });
      expect(after.owned).toBe(true);
      expect(after.ownedPrinting).toBe(p.id);
      expect(liveExtras(after)).toHaveLength(0);
      expect(ownedRarityCount(after)).toBe(1);
      expect(rowOwnsRarity(after, p.id === SR.id ? RARE.id : SR.id)).toBe(false);
      expect(after.rarity).toBe(p.rarity);
      const loaded = guardCollectionRows(data(after));
      expect(ownedRarityCount(row(loaded))).toBe(1);
      for (const m of [mergeAppData(data(after), before), mergeAppData(before, data(after))]) {
        const again = guardCollectionRows(mergeAppData(m, before));
        const r = row(guardCollectionRows(again));
        expect(r.ownedPrinting).toBe(p.id);
        expect(ownedRarityCount(r)).toBe(1);
      }
    });
  }
});

describe('vc65: stored rarity follows the owned printing', () => {
  it('a switch stores the new rarity', () => {
    const after = chooseOwnedRarity(rare(), col([]), SR, '2026-12-26T01:00:00.000Z');
    expect(after.rarity).toBe('Super Rare');
  });
  it('load repairs a vc64 row switched to Super Rare that still says Rare, idempotently, without moving timestamps', () => {
    const stale: Card = { ...rare(), ownedPrinting: SR.id, rarity: 'Rare', ownedUpdatedAt: '2026-12-26T01:00:00.000Z' };
    const once = guardCollectionRows(data(stale));
    expect(row(once).rarity).toBe('Super Rare');
    expect(row(once).ownedUpdatedAt).toBe(stale.ownedUpdatedAt);
    const twice = repairRowRarities(once);
    expect(twice).toBe(once);
  });
  it('leaves unowned rows, matching rows and other collections alone', () => {
    const unowned: Card = { ...rare(), owned: false, ownedPrinting: SR.id };
    expect(row(repairRowRarities(data(unowned))).rarity).toBe('Rare');
    const ok = data(rare());
    expect(repairRowRarities(ok)).toBe(ok);
    const binder: Collection = { ...col([{ ...rare(), ownedPrinting: SR.id }]), kind: 'binder' };
    const bd: AppData = { ...emptyData(), collections: [binder] };
    expect(repairRowRarities(bd)).toBe(bd);
  });
  it('sync with an older copy that still says Rare ends with Super Rare', () => {
    const fixed: Card = { ...rare(), ownedPrinting: SR.id, rarity: 'Super Rare', ownedUpdatedAt: '2026-12-26T01:00:00.000Z' };
    const oldCopy: Card = { ...rare(), ownedPrinting: SR.id, rarity: 'Rare', ownedUpdatedAt: '2026-12-26T01:00:00.000Z' };
    for (const m of [mergeAppData(data(fixed), data(oldCopy)), mergeAppData(data(oldCopy), data(fixed))]) {
      expect(row(guardCollectionRows(m)).rarity).toBe('Super Rare');
    }
  });
  it('addOwnedRarity is unchanged for keep both', () => {
    const b = markKeepBoth(addOwnedRarity(rare(), col([]), SR, '2026-12-26T01:00:00.000Z'));
    expect(b.extraOwned?.every((e) => e.keepBoth)).toBe(true);
  });
});
