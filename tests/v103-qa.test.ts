// Regression tests for Beat's 1.0.2 RC1 blockers (B1–B4) and the 1.0.3 add-date rules.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildPriceIndex, snapshotPrice, type ReprintPriceSnapshot } from '../src/lib/tcgcsv';
import { applySetGroupPrintings, mergeTcgcsvPrinting } from '../src/lib/hydrate-printings';
import { applySnapshotPrices, type CardInfo } from '../src/lib/ygo';
import { applyCatalog, attachSetCards } from '../src/lib/catalog';
import { mergeCards } from '../src/lib/sync';
import { parseBackup } from '../src/lib/backup';
import { reducer, UPGRADE_ADDED_AT } from '../src/lib/useStore';
import { priceFor } from '../src/lib/printings';
import { printingSetLabel } from '../src/lib/reprint-editions';
import type { AppData, Card, Collection } from '../src/lib/types';

const snap: ReprintPriceSnapshot = {
  fetchedAt: '2026-12-06T23:30:00Z', format: 2,
  index: [{ id: 1, name: 'Maze of Memories', abbreviation: 'MAMO' }, { id: 22883, name: "Pharaoh's Servant (Worldwide English)", abbreviation: 'PSV' }, { id: 23054, name: "Pharaoh's Servant (25th Anniversary Edition)", abbreviation: 'PSV' }, { id: 2, name: 'Retro Pack', abbreviation: 'RP01' }, { id: 3, name: 'Retro Pack (2020 Date Reprint)', abbreviation: 'RP01' }],
  groups: {
    '1': { printings: [[1, { number: 'MAMO-EN001', rarity: 'Starlight Rare', price: 998.92, price1st: 998.92 }], [1, { number: 'MAMO-EN001', rarity: 'Ultra Rare', price: 2.45, price1st: 2.45 }], [1, { number: 'MAMO-EN001', rarity: 'Grand Master Rare', price: null, price1st: null }]] },
    '22883': { printings: [[0, { number: 'PSV-EN000', rarity: 'Secret Rare', price: 63.47, price1st: null }]] },
    '23054': { printingId: 'psv-25th', printings: [[0, { number: 'PSV-EN000', rarity: 'Secret Rare', price: 17.62, price1st: null }]] },
    '330': { printingId: 'psv', printings: [[0, { number: 'PSV-000', rarity: 'Secret Rare', price: 56.77, price1st: 675.83 }]] },
    '2': { printings: [[89, { number: 'RP01-EN089', rarity: 'Super Rare', price: 4.29, price1st: null }]] },
    '3': { printings: [[89, { number: 'RP01-EN089', rarity: 'Super Rare', price: 0.45, price1st: null }]] },
  },
};
const idx = buildPriceIndex(snap);
const card = (p: Partial<Card>): Card => ({ id: 'c', number: 'MAMO-EN001', name: 'Sky Striker Ace - Raye', rarity: 'Ultra Rare', price: 2.4, owned: true, ...p });

describe('B1 prices are per number + rarity', () => {
  it('MAMO-EN001 Ultra Rare is $2.45, not the Starlight $998.92', () => {
    expect(snapshotPrice(idx, 'MAMO-EN001', 'Ultra Rare')?.price).toBe(2.45);
    expect(snapshotPrice(idx, 'mamo-en001', 'Starlight Rare')?.price).toBe(998.92);
    const [c] = applySetGroupPrintings([card({})], idx, 'Maze of Memories');
    expect(priceFor(c, { name: 'Maze of Memories' })).toBe(2.45);
  });
  it('several rarities and no match: keeps its own price, never another rarity\'s', () => {
    expect(snapshotPrice(idx, 'MAMO-EN001', 'Ghost Rare')).toBeUndefined();
    const [c] = applySetGroupPrintings([card({ rarity: 'Ghost Rare', price: 3 })], idx, 'Maze of Memories');
    expect(priceFor(c, { name: 'Maze of Memories' })).toBe(3);
  });
  it('a number in two plain groups keeps the lower price (Retro Pack vs 2020 reprint)', () => {
    expect(snapshotPrice(idx, 'RP01-EN089', 'Super Rare')?.price).toBe(0.45);
  });
  it('the shipped snapshot is format 3 with separate MAMO-EN001 rarities', () => {
    const real = JSON.parse(readFileSync('public/tcgcsv-prices.json', 'utf8')) as ReprintPriceSnapshot;
    expect(real.format).toBe(3);
    const rows = buildPriceIndex(real).get('MAMO-EN001') ?? [];
    expect(new Set(rows.map((r) => r.rarity)).size).toBeGreaterThan(1);
    expect(snapshotPrice(buildPriceIndex(real), 'MAMO-EN001', 'Ultra Rare')!.price!).toBeLessThan(20);
  });
});

describe('B2 25th / EU printings get their own price, one source everywhere', () => {
  const jinzo: CardInfo = { id: 1, name: 'Jinzo', type: '', desc: '', imageUrl: '', tcgplayerPrice: null, fetchedAt: '',
    printings: [
      { setName: "Pharaoh's Servant", setCode: 'PSV-000', rarity: 'Secret Rare', price: 79.03 },
      { setName: "Pharaoh's Servant", setCode: 'PSV-EN000', rarity: 'Secret Rare', price: 269.66 },
      { setName: "Pharaoh's Servant", setCode: 'PSV-E000', rarity: 'Secret Rare', price: null },
    ] };
  it('quick-add and card page printings use snapshot prices; the 25th is $17.62 with no 1st Ed', () => {
    const [orig, ann, eu] = applySnapshotPrices(jinzo, idx).printings;
    expect([orig.price, orig.price1st]).toEqual([56.77, 675.83]);
    expect([ann.price, ann.price1st]).toEqual([17.62, null]);
    expect(eu.price).toBeNull(); // -E has no tcgcsv group: never the Original's price
  });
  it('a 1st Ed price is never carried onto a printing whose snapshot row has none', () => {
    const p = mergeTcgcsvPrinting({ id: 'x', label: 'x', number: 'PSV-EN000', rarity: 'Secret Rare', price: 1, price1st: 675.83 }, { number: 'PSV-EN000', rarity: 'Secret Rare', price: 17.62, price1st: null });
    expect(p.price1st).toBeNull();
  });
  it('labels the 25th row (N1)', () => {
    expect(printingSetLabel('Spell Ruler', 'SRL-EN010')).toBe('Spell Ruler (25th Anniversary)');
    expect(printingSetLabel('Spell Ruler', 'SRL-010')).toBe('Spell Ruler');
  });
});

describe('B3 1.0.1 Magic Ruler tile merges into Spell Ruler', () => {
  it('leaves one Spell Ruler tile with the MRL tick marked as the Magic Ruler printing', () => {
    const magic: Collection = { id: 'magic-ruler', name: 'Magic Ruler', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'MRL', cardsLoaded: true,
      cards: [{ id: 'm:0', number: 'MRL-002', name: 'Ameba', rarity: 'Common', price: 0.2, owned: true, ownedUpdatedAt: '2026-12-01T00:00:00Z' }, { id: 'm:1', number: 'MRL-010', name: 'Axe of Despair', rarity: 'Ultra Rare', price: 6, owned: false }] };
    const spell: Collection = { id: 'spell-ruler', name: 'Spell Ruler', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'SRL', cardsLoaded: true,
      cards: [{ id: 's:0', number: 'SRL-002', name: 'Ameba', rarity: 'Common', price: 0.2, owned: false }, { id: 's:1', number: 'SRL-010', name: 'Axe of Despair', rarity: 'Ultra Rare', price: 6, owned: true, ownedUpdatedAt: '2026-12-02T00:00:00Z' }] };
    const data: AppData = { version: 1, trunks: [], updatedAt: 'x', collections: [magic, spell] };
    const sets = [{ name: 'Spell Ruler', code: 'SRL', count: 104, tcgDate: '2003-01-01' }, { name: 'Magic Ruler', code: 'MRL', count: 131, tcgDate: '2002-01-01' }];
    const res = applyCatalog(data, sets, { badgeNew: false, previousCodes: [] });
    const tiles = res.data.collections.filter((c) => /ruler/i.test(c.name));
    expect(tiles.map((t) => t.name)).toEqual(['Spell Ruler']);
    const [ameba, axe] = tiles[0].cards;
    expect([ameba.owned, ameba.ownedPrinting]).toEqual([true, 'mrl']);
    expect(axe.owned).toBe(true);
    expect(res.changed).toBe(true);
  });
});

describe('B4 1st Ed mark survives a list reload', () => {
  it('attachSetCards keeps ownedEdition (Beat\'s zz-qa case)', () => {
    const col: Collection = { id: 'srl', name: 'Spell Ruler', kind: 'set', source: 'YGOPRODeck', cards: [
      { id: 'srl:0', number: 'SRL-039', name: 'Delinquent Duo', rarity: 'Ultra Rare', price: 10, owned: true, ownedPrinting: 'mrl', ownedEdition: '1st', ownedUpdatedAt: 't' }] };
    const out = attachSetCards(col, [{ id: 'n', number: 'SRL-039', name: 'Delinquent Duo', rarity: 'Ultra Rare', price: 11, owned: false }]);
    expect(out.cards[0].owned).toBe(true);
    expect(out.cards[0].ownedPrinting).toBe('mrl');
    expect(out.cards[0].ownedEdition).toBe('1st');
  });
});

describe('add date', () => {
  const st = (cards: Card[]): Parameters<typeof reducer>[0] => ({ data: { version: 1, trunks: [], updatedAt: 'x', collections: [{ id: 'b', name: 'Binder', kind: 'binder', source: 'x', cards }] } as AppData, loaded: true, notice: null });
  type A = Parameters<typeof reducer>[1];
  it('uncheck then re-check brings back the first add date and the original basis', () => {
    let s = st([card({ owned: false, price: 5 })]);
    s = reducer(s, { type: 'toggle', collectionId: 'b', cardId: 'c' } as A);
    const first = s.data.collections[0].cards[0];
    expect(first.addedAt).toBeTruthy();
    const basis = first.basis;
    s = reducer(s, { type: 'toggle', collectionId: 'b', cardId: 'c' } as A);
    expect(s.data.collections[0].cards[0].owned).toBe(false);
    expect(s.data.collections[0].cards[0].addedAt).toBe(first.addedAt);
    s = reducer(s, { type: 'toggle', collectionId: 'b', cardId: 'c' } as A);
    const again = s.data.collections[0].cards[0];
    expect([again.owned, again.addedAt, again.basis]).toEqual([true, first.addedAt, basis]);
  });
  it('kept dates survive sync (including an older client without them) and a backup round-trip', () => {
    const kept = card({ owned: false, ownedUpdatedAt: '2026-12-06T20:00:00Z', addedAt: '2026-12-06T19:00:00Z', basis: 2 });
    const oldClient = card({ owned: false, ownedUpdatedAt: '2026-12-06T21:00:00Z' });
    const [m] = mergeCards([kept], [oldClient]);
    expect([m.owned, m.addedAt, m.basis]).toEqual([false, '2026-12-06T19:00:00Z', 2]);
    const back = parseBackup(JSON.parse(JSON.stringify({ version: 1, trunks: [], collections: [{ id: 'b', name: 'B', kind: 'binder', source: 'x', cards: [{ ...kept, futureField: 'x' }] }] })));
    expect(back.collections[0].cards[0].addedAt).toBe('2026-12-06T19:00:00Z');
    expect((back.collections[0].cards[0] as unknown as Record<string, unknown>).futureField).toBe('x');
  });
  it('cards owned before 1.0.3 get Dec 6, 2026; edits and edit-date keep or set it', () => {
    let s = st([card({ owned: true, price: 5 })]);
    s = reducer(s, { type: 'seedBasis', day: '2026-12-08' } as A);
    expect(s.data.collections[0].cards[0].addedAt).toBe(UPGRADE_ADDED_AT);
    s = reducer(s, { type: 'setCardMeta', collectionId: 'b', cardId: 'c', condition: 'LP' } as A);
    expect(s.data.collections[0].cards[0].addedAt).toBe(UPGRADE_ADDED_AT);
    s = reducer(s, { type: 'setAddedAt', collectionId: 'b', cardId: 'c', addedAt: '2025-01-02T19:00:00.000Z' } as A);
    expect(s.data.collections[0].cards[0].addedAt).toBe('2025-01-02T19:00:00.000Z');
  });
  it('bulk 1st Ed marks every owned card in a set (N9)', () => {
    let s = st([card({ id: 'a' }), card({ id: 'b2', owned: false })]);
    s = reducer(s, { type: 'setEditionAll', collectionId: 'b', edition: '1st' } as A);
    expect(s.data.collections[0].cards.map((c) => c.ownedEdition)).toEqual(['1st', undefined]);
  });
});
