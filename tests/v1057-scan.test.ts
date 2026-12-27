import { describe, expect, it } from 'vitest';
import { applyFilters, COLLECTION_DEFAULT_SORT, type Item } from '../src/lib/filter';
import { candidatesFromTexts, extractRawCodes, printingsForScan, resolveAgainst, scanPath, typedCode } from '../src/lib/set-code-scan';
import { canMarkPrintingOn, markActionFor, rowOwnsPrinting, setRarityVariants } from '../src/lib/printings';
import { reducer } from '../src/lib/useStore';
import { emptyData, type AppData, type Card, type Collection } from '../src/lib/types';
import { dropAzRowsInSets } from '../src/lib/binder-dedupe';
import { guardCollectionRows } from '../src/lib/catalog';
import type { SearchCard } from '../src/lib/printing-search';

const known = new Set(['MAMS', 'ALIN', 'RA03', 'LOB', 'BETB']);
const codes = (t: string) => candidatesFromTexts([t], known).map((c) => c.code);

describe('set-code parsing (1.0.5.7)', () => {
  it('reads the three formats', () => {
    expect(extractRawCodes('MAMS-EN007')).toContainEqual({ prefix: 'MAMS', region: 'EN', num: '007' });
    expect(extractRawCodes('ALIN-EN020')).toContainEqual({ prefix: 'ALIN', region: 'EN', num: '020' });
    expect(extractRawCodes('RA03-EN037')).toContainEqual({ prefix: 'RA03', region: 'EN', num: '037' });
    expect(codes('LOB-001')).toEqual(['LOB-001']);
  });
  it('finds a code inside noisy text, and copes with dash and space variants', () => {
    expect(codes('1st Edition  MAMS-EN007  ©2024 KONAMI')[0]).toBe('MAMS-EN007');
    expect(codes('MAMS – EN007')[0]).toBe('MAMS-EN007');
    expect(codes('MAMS EN007')[0]).toBe('MAMS-EN007');
    expect(codes('mams-en007')[0]).toBe('MAMS-EN007');
    expect(codes('MAMSEN007')[0]).toBe('MAMS-EN007');
  });
  it('ignores text that is not a code', () => {
    expect(extractRawCodes('ATK/1400 DEF/1400')).toEqual([]);
    expect(extractRawCodes('Effect Monster')).toEqual([]);
  });
  it('typed codes are tidied', () => {
    expect(typedCode(' mams en007 ')).toBe('MAMS-EN007');
    expect(typedCode('alin–en020')).toBe('ALIN-EN020');
  });
});

describe('OCR-noise fuzzy matching', () => {
  it('fixes O/0, I/1, S/5, B/8 in the number and region', () => {
    expect(codes('MAMS-EN0O7')[0]).toBe('MAMS-EN007');
    expect(codes('ALIN-EN02O')[0]).toBe('ALIN-EN020');
    expect(codes('ALIN-EN0Z0')[0]).toBe('ALIN-EN020');
    expect(codes('RA03-EN03T')).not.toContain('RA03-EN037'); // T is not one of the swaps
    expect(codes('RA03-EN0S7')[0]).toBe('RA03-EN057');
    expect(codes('MAMS-EN0I8')[0]).toBe('MAMS-EN018');
    expect(codes('MAMS-E1007')[0]).toBe('MAMS-EI007');
    expect(codes('MAMS-5N007')[0]).toBe('MAMS-SN007');
  });
  it('fixes a misread prefix only to a known set', () => {
    expect(codes('RAO3-EN037')[0]).toBe('RA03-EN037');
    expect(codes('MAM5-EN007')[0]).toBe('MAMS-EN007');
    expect(codes('L0B-EN001')[0]).toBe('LOB-EN001');
    expect(codes('BETB-EN001')[0]).toBe('BETB-EN001');
  });
  it('prefers the read with the fewest corrections', () => {
    const c = candidatesFromTexts(['RAO3-EN037'], known);
    expect(c[0]).toEqual({ code: 'RA03-EN037', fixes: 1 });
  });
});

const printing = (setCode: string, rarity: string) => ({ setName: 'Magnificent Maestros', setCode, rarity, price: 1 });
const cards: SearchCard[] = [
  { name: 'Crimson Dragon Quetzalcoatl', printings: [printing('MAMS-EN007', 'Ultra Rare'), printing('MAMS-EN007', 'Ultra Rare (Extended Art)'), printing('RA03-EN037', 'Secret Rare')] },
  { name: 'Argostars - Fierce Parthe', printings: [{ setName: 'Alliance Insight', setCode: 'ALIN-EN020', rarity: 'Super Rare', price: 1 }] },
];

describe('opening the right card with the scanned printing', () => {
  it('a noisy read resolves to the card that owns the code', () => {
    const r = resolveAgainst(candidatesFromTexts(['ALIN-EN02O'], known), cards);
    expect(r).toEqual({ code: 'ALIN-EN020', name: 'Argostars - Fierce Parthe' });
    expect(scanPath(r.name, r.code)).toBe('/card/Argostars%20-%20Fierce%20Parthe?scan=ALIN-EN020');
  });
  it('a code no card has stays editable (name empty, best read kept)', () => {
    expect(resolveAgainst(candidatesFromTexts(['MAMS-EN999'], known), cards)).toEqual({ code: 'MAMS-EN999', name: '' });
  });
  it('lists every rarity of the scanned code, extended art included, and not other codes', () => {
    const list = printingsForScan(cards[0].printings, 'mams-en007');
    expect(list.map((p) => p.rarity)).toEqual(['Ultra Rare', 'Ultra Rare (Extended Art)']);
  });

  const card = (over: Partial<Card>): Card => ({ id: 'c1', number: 'MAMS-EN007', name: 'Crimson Dragon Quetzalcoatl', rarity: 'Ultra Rare', price: 1, owned: false, ...over });
  const setCol = (): Collection => ({ id: 'mams', name: 'Magnificent Maestros', kind: 'set', source: 'x', setCode: 'MAMS', cardsLoaded: true, cards: [card({})] });
  const stateWith = (col: Collection) => ({ data: { ...emptyData(), collections: [col] }, loaded: true } as unknown as Parameters<typeof reducer>[0]);

  it('the scanned printing can be marked with its rarity, then condition, copies, edition and price paid set', () => {
    const col = setCol();
    const ext = printingsForScan(cards[0].printings, 'MAMS-EN007')[1];
    expect(canMarkPrintingOn(col, col.cards[0], ext)).toBe(true);
    let st = reducer(stateWith(col), markActionFor(col, col.cards[0], ext));
    let c = (st.data as AppData).collections[0].cards[0];
    expect(c.owned).toBe(true);
    expect(c.ownedPrinting).toBe('MAMS-EN007|ultra rare (extended art)');
    expect(rowOwnsPrinting((st.data as AppData).collections[0], c, ext)).toBe(true);
    st = reducer(st, { type: 'setCardMeta', collectionId: 'mams', cardId: 'c1', rowKey: 'mams-en007|crimson dragon quetzalcoatl', condition: 'LP', qty: 3, paid: 2.5 });
    st = reducer(st, { type: 'setOwnedEdition', collectionId: 'mams', cardId: 'c1', rowKey: 'mams-en007|crimson dragon quetzalcoatl', edition: '1st' });
    c = (st.data as AppData).collections[0].cards[0];
    expect(c).toMatchObject({ condition: 'LP', qty: 3, paid: 2.5, ownedEdition: '1st' });
  });
});

describe('a collection opens sorted by set number', () => {
  const mk = (n: string): Item => ({ card: { id: n, number: n, name: n, rarity: 'Common', price: null, owned: false }, col: { id: 'c', name: 'C', kind: 'set', source: 'x', cards: [] }, idx: 0 });
  it('default is set number, ascending, numerically', () => {
    expect(COLLECTION_DEFAULT_SORT).toBe('number');
    const items = ['ALIN-EN010', 'ALIN-EN002', 'ALIN-EN001', 'ALIN-EN100'].map(mk);
    const out = applyFilters(items, { q: '', status: 'all', rarity: '', sort: COLLECTION_DEFAULT_SORT, groupBy: 'none' });
    expect(out.map((i) => i.card.number)).toEqual(['ALIN-EN001', 'ALIN-EN002', 'ALIN-EN010', 'ALIN-EN100']);
  });
});

describe('rarity chips on a set row (Mementomictlan VASM-EN008: Collector\'s Rare and Rare)', () => {
  const card: Card = { id: 'v:0', number: 'VASM-EN008', name: 'Mementomictlan', rarity: "Collector's Rare", price: 16.49, owned: true, ownedPrinting: "VASM-EN008|collector's rare", qty: 1, basis: 16.49, addedAt: '2026-12-09T19:00:00.000Z' };
  const rare = { id: 'VASM-EN008|rare', label: 'Valiant Smashers', number: 'VASM-EN008', rarity: 'Rare', price: 0.26 };
  const other = { id: 'MP24-EN298|ultra rare', label: '25th Anniversary Tin', number: 'MP24-EN298', rarity: 'Ultra Rare', price: 1 };
  it('a row whose own list is not loaded still offers every rarity of its code, and only its code', () => {
    expect(setRarityVariants(card).map((p) => p.rarity)).toEqual(["Collector's Rare"]);
    expect(setRarityVariants(card, [rare, other]).map((p) => p.rarity)).toEqual(["Collector's Rare", 'Rare']);
  });
  it('picking Rare marks that rarity and keeps condition and copies', () => {
    const col: Collection = { id: 'vs', name: 'Valiant Smashers', kind: 'set', source: 'x', setCode: 'VASM', cardsLoaded: true, cards: [{ ...card, condition: 'NM' }] };
    const st = reducer({ data: { ...emptyData(), collections: [col] }, loaded: true } as unknown as Parameters<typeof reducer>[0], { type: 'setOwnedPrinting', collectionId: 'vs', cardId: 'v:0', rowKey: 'vasm-en008|mementomictlan', printingId: rare.id, printing: rare });
    const c = (st.data as AppData).collections[0].cards[0];
    expect(c).toMatchObject({ owned: true, ownedPrinting: 'VASM-EN008|rare', rarity: 'Rare', condition: 'NM', qty: 1 });
  });
});

describe('a card in a set collection is not also in the A-Z binder', () => {
  const mk = (over: Partial<Card>): Card => ({ id: 'x', number: 'VASM-EN008', name: 'Mementomictlan', rarity: "Collector's Rare", price: 1, owned: false, ...over });
  const setCol = (cards: Card[]): Collection => ({ id: 'vs', name: 'Valiant Smashers', kind: 'set', source: 'x', setCode: 'VASM', cardsLoaded: true, cards });
  const az = (cards: Card[]): Collection => ({ id: 'az', name: 'Special Binder (A-Z)', kind: 'binder', source: 'x', cards });
  const data = (...collections: Collection[]) => ({ ...emptyData(), collections });

  it('an unowned A-Z row that is in a set is dropped, with a removal note for sync', () => {
    const d = data(setCol([mk({ id: 'vs:0' })]), az([mk({ id: 'az:0' }), mk({ id: 'az:1', number: 'LDS2-EN015', name: 'Other Card' })]));
    const { data: out, report } = dropAzRowsInSets(d, '2026-12-09T20:00:00.000Z');
    expect(report).toEqual([{ name: 'Mementomictlan', number: 'VASM-EN008', rarity: "Collector's Rare", action: 'dropped', set: 'Valiant Smashers' }]);
    expect(out.collections[1].cards.map((c) => c.name)).toEqual(['Other Card']);
    expect(out.collections[1].removed).toEqual([{ key: 'vasm-en008|mementomictlan', at: '2026-12-09T20:00:00.000Z' }]);
  });
  it('an owned A-Z row moves its mark (rarity, condition, copies, paid, date) to the set row', () => {
    const owned = mk({ id: 'az:0', owned: true, ownedPrinting: "VASM-EN008|collector's rare", condition: 'LP', qty: 2, paid: 10, basis: 20, addedAt: '2026-12-09T19:00:00.000Z', ownedEdition: '1st' });
    const { data: out, report } = dropAzRowsInSets(data(setCol([mk({ id: 'vs:0' })]), az([owned])), '2026-12-09T20:00:00.000Z');
    expect(report[0].action).toBe('moved');
    expect(out.collections[1].cards).toEqual([]);
    expect(out.collections[0].cards[0]).toMatchObject({ owned: true, ownedPrinting: "VASM-EN008|collector's rare", condition: 'LP', qty: 2, paid: 10, basis: 20, ownedEdition: '1st', addedAt: '2026-12-09T19:00:00.000Z' });
  });
  it('same rarity already owned in the set: copies are added; a different rarity or no clear match: the A-Z row stays', () => {
    const setOwned = mk({ id: 'vs:0', owned: true, ownedPrinting: "VASM-EN008|collector's rare", qty: 1, basis: 16.49 });
    const merged = dropAzRowsInSets(data(setCol([setOwned]), az([mk({ id: 'az:0', owned: true, qty: 1, basis: 16.49 })]))).data;
    expect(merged.collections[0].cards[0]).toMatchObject({ qty: 2, basis: 32.98 });
    expect(merged.collections[1].cards).toEqual([]);
    const diff = dropAzRowsInSets(data(setCol([setOwned]), az([mk({ id: 'az:0', owned: true, rarity: 'Rare', ownedPrinting: 'VASM-EN008|rare' })])));
    expect(diff.report[0].action).toBe('kept');
    expect(diff.data.collections[1].cards).toHaveLength(1);
  });
  it('other binders and A-Z rows not in any set are left alone, and the entry guard applies the rule', () => {
    const personal: Collection = { id: 'p', name: 'Personal Binder', kind: 'binder', source: 'x', cards: [mk({ id: 'p:0' })] };
    const guarded = guardCollectionRows(data(setCol([mk({ id: 'vs:0' })]), personal, az([mk({ id: 'az:0' })])));
    expect(guarded.collections[1].cards).toHaveLength(1);
    // vc67: the entry guard also seeds the 275 missing retail cards into A-Z; they are not set cards.
    expect(guarded.collections[2].cards.filter((c) => !c.id.includes(':azclassic-'))).toHaveLength(0);
    expect(guarded.collections[2].cards.filter((c) => c.id.includes(':azclassic-'))).toHaveLength(275);
  });
});
