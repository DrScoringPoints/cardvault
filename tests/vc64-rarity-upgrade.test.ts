import { describe, expect, it } from 'vitest';
import { chooseOwnedRarity, liveExtras, rowOwnsRarity } from '../src/lib/extra-owned';
import { reducer } from '../src/lib/useStore';
import { emptyData, type AppData, type Card, type CardPrinting, type Collection } from '../src/lib/types';
import { mergeAppData } from '../src/lib/sync';
import { ownedEntries } from '../src/lib/stats';
import { rarityFor } from '../src/lib/printings';

const RARE: CardPrinting = { id: 'GLVI-EN034|rare', label: 'Glorious Victors', number: 'GLVI-EN034', rarity: 'Rare', price: 0.21 };
const SR: CardPrinting = { id: 'GLVI-EN034|super rare', label: 'Glorious Victors', number: 'GLVI-EN034', rarity: 'Super Rare', price: 0.56 };
const KEY = 'glvi-en034|trirealm rift blaze';

// His row before the upgrade: owned as Rare since Dec 25 6:16 PM CT.
const rare = (): Card => ({
  id: 'glorious-victors:41', number: 'GLVI-EN034', name: 'Trirealm Rift Blaze', rarity: 'Rare', price: 0.21, owned: true,
  ownedUpdatedAt: '2026-12-26T00:16:44.501Z', ownedPrinting: 'GLVI-EN034|rare', ownedEdition: 'unl', basis: 0.21, addedAt: '2026-12-26T00:16:44.501Z',
  printings: [RARE, SR],
});
// His row after the vc63 bug: Rare still owned, Super Rare added as an extra rarity.
const stuck = (): Card => ({ ...rare(), ownedUpdatedAt: '2026-12-26T00:43:24.969Z', extraOwned: [{ ownedPrinting: 'GLVI-EN034|super rare', addedAt: '2026-12-26T00:42:56.938Z', updatedAt: '2026-12-26T00:42:56.938Z', basis: 0.56 }] });
const col = (cards: Card[]): Collection => ({ id: 'glorious-victors', name: 'Glorious Victors', kind: 'set', source: 'x', setCode: 'GLVI', cardsLoaded: true, cards });
const st = (cols: Collection[]) => ({ data: { ...emptyData(), collections: cols }, loaded: true } as unknown as Parameters<typeof reducer>[0]);
const pick = (c: Card, p: CardPrinting, addRarity = true) => {
  const s = reducer(st([col([c])]), { type: 'setOwnedPrinting', collectionId: 'glorious-victors', cardId: c.id, rowKey: KEY, printingId: p.id, printing: p, addRarity });
  return (s.data as AppData).collections[0].cards[0];
};
const data = (c: Card): AppData => ({ ...emptyData(), collections: [col([c])] });

describe('vc64: picking another rarity upgrades the owned copy', () => {
  it('Rare owned, tap Super Rare: same row becomes Super Rare, Rare is no longer owned, no extra', () => {
    const after = pick(rare(), SR);
    expect(after.owned).toBe(true);
    expect(after.ownedPrinting).toBe(SR.id);
    expect(liveExtras(after)).toHaveLength(0);
    expect(rowOwnsRarity(after, RARE.id)).toBe(false);
    expect(rowOwnsRarity(after, SR.id)).toBe(true);
    expect(rarityFor(after, col([after])).toLowerCase()).toBe('super rare');
    expect(after.addedAt).toBe(rare().addedAt);
    expect(after.ownedEdition).toBe('unl');
    expect(after.basis).toBe(0.56);
  });

  it('keeps condition, copies and paid; paid basis stays paid x copies', () => {
    const c: Card = { ...rare(), condition: 'LP', qty: 2, paid: 0.5, basis: 1 };
    const after = pick(c, SR);
    expect(after.condition).toBe('LP');
    expect(after.qty).toBe(2);
    expect(after.paid).toBe(0.5);
    expect(after.basis).toBe(1);
    expect(after.addedAt).toBe(c.addedAt);
  });

  it('the vault sheet rarity list (addRarity false) also leaves no old extra owned', () => {
    const after = pick(stuck(), SR, false);
    expect(after.ownedPrinting).toBe(SR.id);
    expect(liveExtras(after)).toHaveLength(0);
    expect(rowOwnsRarity(after, RARE.id)).toBe(false);
  });

  it('his stuck row (Rare owned + Super Rare extra): tapping Super Rare leaves only Super Rare owned', () => {
    const after = pick(stuck(), SR);
    expect(after.owned).toBe(true);
    expect(after.ownedPrinting).toBe(SR.id);
    expect(liveExtras(after)).toHaveLength(0);
    expect(rowOwnsRarity(after, RARE.id)).toBe(false);
    expect(after.addedAt).toBe(stuck().addedAt);
  });

  it('tapping the rarity already owned alone changes nothing', () => {
    const c = rare();
    expect(pick(c, RARE)).toEqual(c);
  });

  it('a needed row takes the tapped rarity, as before', () => {
    const c: Card = { id: 'glorious-victors:41', number: 'GLVI-EN034', name: 'Trirealm Rift Blaze', rarity: 'Rare', price: 0.21, owned: false, printings: [RARE, SR] };
    const after = chooseOwnedRarity(c, col([c]), SR, 'T');
    expect(after.owned).toBe(true);
    expect(after.ownedPrinting).toBe(SR.id);
    expect(liveExtras(after)).toHaveLength(0);
  });

  it('old primary unchecked, Super Rare owned as extra: tapping Super Rare makes the row owned as Super Rare', () => {
    const c: Card = { ...stuck(), owned: false };
    const after = pick(c, SR);
    expect(after.owned).toBe(true);
    expect(after.ownedPrinting).toBe(SR.id);
    expect(liveExtras(after)).toHaveLength(0);
  });

  it('portfolio counts one copy at the Super Rare price after the upgrade', () => {
    const before = ownedEntries([col([rare()])]);
    const after = ownedEntries([col([pick(stuck(), SR)])]);
    expect(before).toHaveLength(1);
    expect(after).toHaveLength(1);
    expect(after[0].value).toBeCloseTo(0.56, 2);
  });

  it('sync with the older Rare copy, both directions, keeps the Super Rare upgrade', () => {
    const upgraded = pick(rare(), SR);
    for (const old of [rare(), stuck()]) {
      const a = mergeAppData(data(upgraded), data(old)).collections[0].cards;
      const b = mergeAppData(data(old), data(upgraded)).collections[0].cards;
      for (const cards of [a, b]) {
        expect(cards).toHaveLength(1);
        expect(cards[0].ownedPrinting).toBe(SR.id);
        expect(cards[0].owned).toBe(true);
        expect(liveExtras(cards[0])).toHaveLength(0);
        expect(rowOwnsRarity(cards[0], RARE.id)).toBe(false);
      }
    }
  });

  it('sync of the fixed stuck row with the vc63 stuck copy, both directions, does not bring Rare back', () => {
    const fixed = pick(stuck(), SR);
    for (const cards of [mergeAppData(data(fixed), data(stuck())).collections[0].cards, mergeAppData(data(stuck()), data(fixed)).collections[0].cards]) {
      expect(cards[0].ownedPrinting).toBe(SR.id);
      expect(liveExtras(cards[0])).toHaveLength(0);
      expect(rowOwnsRarity(cards[0], RARE.id)).toBe(false);
    }
  });
});

describe('vc64: Keep both stays possible, but only when chosen', () => {
  it('Keep both adds Super Rare next to the owned Rare', () => {
    const c = rare();
    const s = reducer(st([col([c])]), { type: 'setOwnedPrinting', collectionId: 'glorious-victors', cardId: c.id, rowKey: KEY, printingId: SR.id, printing: SR, keepBoth: true });
    const after = (s.data as AppData).collections[0].cards[0];
    expect(after.ownedPrinting).toBe(RARE.id);
    expect(rowOwnsRarity(after, RARE.id)).toBe(true);
    expect(rowOwnsRarity(after, SR.id)).toBe(true);
    expect(liveExtras(after)).toHaveLength(1);
  });
  it('a plain tap never keeps both', () => {
    const after = pick(rare(), SR);
    expect(rowOwnsRarity(after, RARE.id)).toBe(false);
    expect(rowOwnsRarity(after, SR.id)).toBe(true);
  });
});
