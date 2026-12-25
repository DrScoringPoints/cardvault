import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attachSetCards, cardsFromSetInfo, guardCollectionRows } from '../src/lib/catalog';
import { repairCollectionData } from '../src/lib/mojibake';
import { dedupeSetCodeRows, dedupeSetCollections } from '../src/lib/set-code-dedupe';
import { parsePrinting, type CardInfo } from '../src/lib/ygo';
import type { AppData, Card, Collection } from '../src/lib/types';

// Fixed copy of the Dec 19 collection (Magnificent Maestros still 125 rows, with its separate extended-art rows).
// The live /workspace/cardvault-wishlist/collection.json changes over time (now 119 MAMS rows), so it is not read here.
const seed = () => JSON.parse(readFileSync('tests/fixtures/cardvault-collection-vc57-seed.json', 'utf8')) as AppData;
const mamsOf = (d: AppData) => d.collections.find((c) => c.id === 'magnificent-maestros')!;

const base007: Card = { id: 'magnificent-maestros:20', number: 'MAMS-EN007', name: 'Crimson Dragon Quetzalcoatl', rarity: 'Ultra Rare', price: 0.78, owned: false };
const ext007: Card = { id: 'magnificent-maestros:125', number: 'MAMS-EN007', name: 'Crimson Dragon Quetzalcoatl (extended art)', rarity: 'Ultra Rare', price: 0.78, owned: true, ownedPrinting: 'MAMS-EN007|ultra rare (extended art)', ownedEdition: 'unl', basis: 34.25, condition: 'LP', qty: 2, paid: 30, addedAt: '2026-12-06T22:02:06.164Z' };

function withMams(cards: Card[]): Collection {
  const col = mamsOf(seed());
  return { ...col, cards };
}

describe('vc57 duplicate set-code rows in standard sets', () => {
  it('1 owned extended-art row + 1 unowned base row -> one owned slot keeping the extended-art printing and its details', () => {
    const col = dedupeSetCodeRows(withMams([base007, ext007]));
    expect(col.cards.length).toBe(1);
    const c = col.cards[0];
    expect(c.name).toBe('Crimson Dragon Quetzalcoatl');
    expect(c.number).toBe('MAMS-EN007');
    expect(c.owned).toBe(true);
    expect(c.ownedPrinting).toBe('MAMS-EN007|ultra rare (extended art)');
    expect(c.condition).toBe('LP');
    expect(c.qty).toBe(2);
    expect(c.paid).toBe(30);
    expect(c.basis).toBe(34.25);
    expect(c.addedAt).toBe('2026-12-06T22:02:06.164Z');
    expect(c.ownedEdition).toBe('unl');
  });

  it('both owned (normal Ultra Rare + Extended Art) -> one slot, second owned printing kept in extraOwned', () => {
    const normal: Card = { ...base007, owned: true, ownedPrinting: 'MAMS-EN007|ultra rare', qty: 1, basis: 0.78, condition: 'NM' };
    const col = dedupeSetCodeRows(withMams([normal, ext007]));
    expect(col.cards.length).toBe(1);
    const c = col.cards[0];
    expect(c.owned).toBe(true);
    expect(c.ownedPrinting).toBe('MAMS-EN007|ultra rare (extended art)');
    expect(c.qty).toBe(2);
    const extra = (c.extraOwned ?? []).filter((e) => !e.deleted);
    expect(extra.map((e) => e.ownedPrinting)).toEqual(['MAMS-EN007|ultra rare']);
    expect(extra[0].basis).toBe(0.78);
  });

  it('is idempotent and leaves the real seed (no duplicates) unchanged', () => {
    const d = seed();
    expect(dedupeSetCollections(d)).toBe(d);
    const dup = { ...d, collections: d.collections.map((c) => (c.id === 'magnificent-maestros' ? { ...c, cards: [...c.cards, { ...base007 }] } : c)) };
    const once = dedupeSetCollections(dup);
    expect(mamsOf(once).cards.length).toBe(125);
    expect(dedupeSetCollections(once)).toBe(once);
    const repaired = repairCollectionData(dup);
    expect(repaired.changed).toBe(true);
    expect(mamsOf(repaired.data).cards.filter((c) => c.number === 'MAMS-EN007').length).toBe(1);
    expect(guardCollectionRows(dup).collections.find((c) => c.id === 'magnificent-maestros')!.cards.length).toBe(125);
  });

  it('does not merge different cards that share a code, or rows in binders', () => {
    const blcr: Collection = { id: 'blcr', name: 'BLCR', kind: 'set', source: 'YGOPRODeck', cards: [
      { id: 'a', number: 'BLCR-EN015', name: 'Advanced Crystal Beast Cobalt Eagle', rarity: 'Secret Rare', price: null, owned: false },
      { id: 'b', number: 'BLCR-EN015', name: 'Advanced Crystal Beast Sapphire Pegasus', rarity: 'Secret Rare', price: null, owned: true },
    ] };
    expect(dedupeSetCodeRows(blcr)).toBe(blcr);
    const binder: Collection = { id: 'personal-binder', name: 'Personal Binder', kind: 'binder', source: 'YGOPRODeck', cards: [base007, ext007] };
    expect(dedupeSetCodeRows(binder)).toBe(binder);
    const d = seed();
    for (const c of d.collections.filter((x) => x.kind !== 'set')) expect(dedupeSetCodeRows(c)).toBe(c);
  });

  it('a set-list reload matches the saved "<card> (extended art)" row to the catalog row instead of adding a second MAMS-EN007', () => {
    const col = mamsOf(seed());
    const recs = JSON.parse(readFileSync('tests/fixtures/ygoprodeck-magnificent-maestros-set.json', 'utf8')).data;
    const infos: CardInfo[] = recs.map((rec: any) => ({ id: rec.id, name: rec.name, type: rec.type, desc: '', imageUrl: '', tcgplayerPrice: null, fetchedAt: '', printings: (rec.card_sets ?? []).map(parsePrinting) }));
    const dupCol = { ...col, cardsLoaded: false, cards: [...col.cards, { ...base007 }] };
    for (const input of [{ ...col, cardsLoaded: false }, dupCol]) {
      const next = attachSetCards(input, cardsFromSetInfo(infos, col.name, col.setCode ?? '', col.id));
      for (const code of ['MAMS-EN007', 'MAMS-EN009']) {
        const rows = next.cards.filter((c) => c.number === code);
        expect(rows.length).toBe(1);
        expect(rows[0].owned).toBe(true);
        expect(rows[0].ownedPrinting).toBe(code + '|ultra rare (extended art)');
        expect(rows[0].name).not.toMatch(/extended art/i);
      }
      expect(next.cards.length).toBe(125);
      expect(next.cards.filter((c) => c.owned).length).toBe(103);
    }
  });
});
