import { describe, expect, it } from 'vitest';
import { mergeAzDuplicateRows } from '../src/lib/binder-dedupe';
import { mergeAllPrintings } from '../src/lib/all-printings';
import { applySetGroupPrintings } from '../src/lib/hydrate-printings';
import type { AppData, Card, Collection } from '../src/lib/types';

// vc59: Spirit with Eyes of Blue's A-Z row is SDWD-EN033 Ultra Rare but owned as MP25-EN049 Starlight Rare.
const api = [
  { setName: '2025 Mega-Pack Tin', setCode: 'MP25-EN049', rarity: 'Starlight Rare', price: 4.41 },
  { setName: 'Structure Deck: Blue-Eyes White Destiny', setCode: 'SDWD-EN033', rarity: 'Ultra Rare', price: 0.58 },
];
const filledSpirit: Card = {
  id: 'special-binder-a-z:900', name: 'Spirit with Eyes of Blue', number: 'SDWD-EN033', rarity: 'Ultra Rare', price: 0.58, owned: true,
  page: 12, slot: 3, set: '2025 Mega-Pack Tin', ownedPrinting: 'MP25-EN049|starlight rare', ownedEdition: '1st', basis: 4.41,
};
const az = (cards: Card[]): Collection => ({ id: 'special-binder-a-z', name: 'Special Binder (A-Z)', kind: 'binder', source: 't', cards });
const ownedOf = (rows: ReturnType<typeof mergeAllPrintings>) => rows.filter((r) => r.owned).map((r) => r.setCode + ' ' + r.rarity);

describe('vc59 All Printings counts the printing actually owned', () => {
  it('hydrated A-Z row kept as SDWD-EN033 but owned as MP25-EN049: only MP25-EN049 Starlight Rare is owned (Owned 1)', () => {
    const cards = applySetGroupPrintings([filledSpirit], null, 'Special Binder (A-Z)');
    expect(cards[0].printings?.map((p) => p.number).sort()).toEqual(['MP25-EN049', 'SDWD-EN033']);
    const rows = mergeAllPrintings('Spirit with Eyes of Blue', api, [az(cards)]);
    expect(rows).toHaveLength(2);
    expect(ownedOf(rows)).toEqual(['MP25-EN049 Starlight Rare']);
  });

  it('same row before hydration (no printing list): only MP25-EN049 is owned', () => {
    const rows = mergeAllPrintings('Spirit with Eyes of Blue', api, [az([filledSpirit])]);
    expect(ownedOf(rows)).toEqual(['MP25-EN049 Starlight Rare']);
  });

  it('the load cleanup of a needed SDWD-EN033 + owned MP25-EN049 pair ends with Owned 1', () => {
    const needed: Card = { id: 'special-binder-a-z:901', name: 'Spirit with Eyes of Blue', number: 'SDWD-EN033', rarity: 'Ultra Rare', price: 0.58, owned: false };
    const dup: Card = { id: 'special-binder-a-z:cardpage-1', number: 'MP25-EN049', name: 'Spirit with Eyes of Blue', rarity: 'Starlight Rare', price: 4.41, owned: true, ownedPrinting: 'MP25-EN049|starlight rare' };
    const d = { version: 1, collections: [az([needed, dup])], trunks: [] } as unknown as AppData;
    const m = mergeAzDuplicateRows(d, '2026-12-25T18:00:00.000Z');
    const cols = m.collections.map((c) => ({ ...c, cards: applySetGroupPrintings(c.cards, null, c.name) }));
    expect(az(cols[0].cards).cards.filter((c) => c.name === 'Spirit with Eyes of Blue')).toHaveLength(1);
    expect(ownedOf(mergeAllPrintings('Spirit with Eyes of Blue', api, cols))).toEqual(['MP25-EN049 Starlight Rare']);
  });

  it('SDWD-EN033 also counts when it is really owned in another collection', () => {
    const sdwd: Collection = { id: 'sdwd', name: 'Structure Deck: Blue-Eyes White Destiny', kind: 'set', source: 't', setCode: 'SDWD', cards: [
      { id: 'sdwd:0', number: 'SDWD-EN033', name: 'Spirit with Eyes of Blue', rarity: 'Ultra Rare', price: 0.58, owned: true },
    ] };
    const cards = applySetGroupPrintings([filledSpirit], null, 'Special Binder (A-Z)');
    expect(ownedOf(mergeAllPrintings('Spirit with Eyes of Blue', api, [az(cards), sdwd])).sort()).toEqual(['MP25-EN049 Starlight Rare', 'SDWD-EN033 Ultra Rare']);
  });

  it('an ordinary owned binder row still marks its own printing, and a needed row marks none', () => {
    const own: Card = { id: 'p1', number: 'MP25-EN049', name: 'Spirit with Eyes of Blue', rarity: 'Starlight Rare', price: 4.41, owned: true, ownedPrinting: 'MP25-EN049|starlight rare' };
    expect(ownedOf(mergeAllPrintings('Spirit with Eyes of Blue', api, [az(applySetGroupPrintings([own], null, 'A-Z'))]))).toEqual(['MP25-EN049 Starlight Rare']);
    const noMark: Card = { id: 'p2', number: 'SDWD-EN033', name: 'Spirit with Eyes of Blue', rarity: 'Ultra Rare', price: 0.58, owned: true };
    expect(ownedOf(mergeAllPrintings('Spirit with Eyes of Blue', api, [az([noMark])]))).toEqual(['SDWD-EN033 Ultra Rare']);
    const needed: Card = { ...noMark, id: 'p3', owned: false };
    expect(ownedOf(mergeAllPrintings('Spirit with Eyes of Blue', api, [az([needed])]))).toEqual([]);
  });
});
