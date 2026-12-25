import { describe, expect, it } from 'vitest';
import { markOwnedActions } from '../src/lib/printing-homes';
import { mergeAzDuplicateRows } from '../src/lib/binder-dedupe';
import { guardCollectionRows } from '../src/lib/catalog';
import { reducer } from '../src/lib/useStore';
import { pickScanDestination } from '../src/lib/scan-v13';
import type { AppData, Card, Collection } from '../src/lib/types';

const mp25 = { setCode: 'MP25-EN049', setName: '2025 Mega-Pack Tin', rarity: 'Starlight Rare', price: 4.41 };

const neededSpirit: Card = { id: 'special-binder-a-z:900', name: 'Spirit with Eyes of Blue', number: 'SDWD-EN033', rarity: 'Ultra Rare', price: 0.58, owned: false, page: 12, slot: 3, set: 'Structure Deck' };
const ownedDup: Card = { id: 'special-binder-a-z:cardpage-1798057695884', number: 'MP25-EN049', name: 'Spirit with Eyes of Blue', rarity: 'Starlight Rare', price: 4.41, owned: true, ownedPrinting: 'MP25-EN049|starlight rare', ownedUpdatedAt: '2026-12-23T20:29:25.324Z', addedAt: '2026-12-23T20:28:15.884Z', set: '2025 Mega-Pack Tin', basis: 4.41, ownedEdition: '1st', condition: 'NM', qty: 1 };

function cols(azCards: Card[]): Collection[] {
  return [
    { id: 'special-binder-a-z', name: 'Special Binder (A-Z)', kind: 'binder', source: 't', cards: azCards },
    { id: 'personal-binder', name: 'Personal Binder', kind: 'binder', source: 't', cards: [] },
    { id: 'blazing-dominion', name: 'Blazing Dominion', kind: 'set', source: 't', setCode: 'BLZD', cards: [
      { id: 'blazing-dominion:0', number: 'BLZD-EN011', name: 'Nervedo the Shadebeast Power Patron', rarity: 'Secret Rare', price: 1, owned: false },
    ] },
  ];
}
const data = (collections: Collection[]): AppData => ({ version: 1, collections, trunks: [] } as unknown as AppData);
const azOf = (cs: readonly Collection[]) => cs.find((c) => c.id === 'special-binder-a-z')!;
const spirit = (cs: readonly Collection[]) => azOf(cs).cards.filter((c) => c.name === 'Spirit with Eyes of Blue');

function apply(collections: Collection[], acts: Record<string, unknown>[]): Collection[] {
  let st = { data: data(collections), loaded: true, notice: null } as unknown as Parameters<typeof reducer>[0];
  for (const a of acts) st = reducer(st, a as unknown as Parameters<typeof reducer>[1]);
  return st.data.collections;
}

describe('vc59 Special Binder (A-Z) fills the existing needed row', () => {
  it('marking MP25-EN049 Starlight Rare fills the needed SDWD-EN033 row instead of adding a second entry', () => {
    const c = cols([neededSpirit, { id: 'x', name: 'Rude Kaiser', number: 'SDK-027', rarity: 'Common', price: 1, owned: false }]);
    const acts = markOwnedActions(c, 'Spirit with Eyes of Blue', mp25);
    expect(acts).toEqual([expect.objectContaining({ type: 'setOwnedPrinting', collectionId: 'special-binder-a-z', cardId: neededSpirit.id, keepNumber: true })]);
    const after = apply(c, acts);
    const rows = spirit(after);
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatchObject({ id: neededSpirit.id, number: 'SDWD-EN033', owned: true, ownedPrinting: 'MP25-EN049|starlight rare', rarity: 'Ultra Rare', set: '2025 Mega-Pack Tin', page: 12, slot: 3 });
    expect(rows[0].addedAt).toBeTruthy();
    expect(rows[0].basis).toBe(4.41);
  });

  it('a card with no A-Z row still gets a new A-Z row', () => {
    const acts = markOwnedActions(cols([]), 'Spirit with Eyes of Blue', mp25);
    expect(acts[0]).toMatchObject({ type: 'addCard', collectionId: 'special-binder-a-z' });
  });

  it('a tracked set row for the printing is still the home, not A-Z', () => {
    const acts = markOwnedActions(cols([neededSpirit]), 'Nervedo the Shadebeast Power Patron', { setCode: 'BLZD-EN011', setName: 'Blazing Dominion', rarity: 'Secret Rare', price: 1 });
    expect(acts[0]).toMatchObject({ collectionId: 'blazing-dominion' });
  });

  it('scan into A-Z fills an existing needed row of the same card', () => {
    const cand = { name: 'Spirit with Eyes of Blue', printing: { id: 'MP25-EN049|starlight rare', label: '2025 Mega-Pack Tin', number: 'MP25-EN049', rarity: 'Starlight Rare', price: 4.41 } };
    const dest = pickScanDestination(cols([neededSpirit]), cand as never, '2026-12-25T00:00:00.000Z');
    expect(dest).toMatchObject({ collectionId: 'special-binder-a-z', prev: neededSpirit, keepNumber: true });
    expect(dest?.newCard).toBeUndefined();
  });
});

describe('vc59 cleanup merges an existing duplicate A-Z pair', () => {
  it('needed row + owned duplicate -> one owned entry with the owned copy details', () => {
    const d = data(cols([neededSpirit, ownedDup]));
    const out = mergeAzDuplicateRows(d, '2026-12-25T18:00:00.000Z');
    const rows = spirit(out.collections);
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatchObject({ id: neededSpirit.id, number: 'SDWD-EN033', owned: true, ownedPrinting: 'MP25-EN049|starlight rare', rarity: 'Ultra Rare', set: '2025 Mega-Pack Tin', basis: 4.41, ownedEdition: '1st', condition: 'NM', qty: 1, addedAt: ownedDup.addedAt, page: 12, slot: 3 });
    expect(azOf(out.collections).removed).toEqual(expect.arrayContaining([{ key: 'mp25-en049|spirit with eyes of blue', at: '2026-12-25T18:00:00.000Z' }]));
    expect(mergeAzDuplicateRows(out, '2026-12-26T00:00:00.000Z')).toBe(out);
    expect(guardCollectionRows(d).collections && spirit(guardCollectionRows(d).collections).length).toBe(1);
  });

  it('leaves two owned rows of one name alone (no owned data dropped)', () => {
    const second: Card = { ...ownedDup, id: 'b', number: 'RA04-EN001', ownedPrinting: 'RA04-EN001|ultra rare' };
    const d = data(cols([ownedDup, second]));
    expect(mergeAzDuplicateRows(d)).toBe(d);
  });

  it('does not touch Personal Binder', () => {
    const pb: Collection = { id: 'personal-binder', name: 'Personal Binder', kind: 'binder', source: 't', cards: [neededSpirit, ownedDup] };
    const d = data([pb]);
    expect(mergeAzDuplicateRows(d)).toBe(d);
  });
});
