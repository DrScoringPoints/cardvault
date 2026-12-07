import { describe, expect, it } from 'vitest';
import { collectionWorth, ownedIdentityKey } from '../src/lib/stats';
import { nameQueryOf, matchPrintings, tokenizeQuery, type SearchCard } from '../src/lib/printing-search';
import type { Card, Collection } from '../src/lib/types';

const jinzo: SearchCard = {
  name: 'Jinzo',
  printings: [
    { setName: "Pharaoh's Servant", setCode: 'PSV-000', rarity: 'Secret Rare', price: 56.77, price1st: 675.83 },
    { setName: "Pharaoh's Servant (25th Anniversary Edition)", setCode: 'PSV-EN000', rarity: 'Secret Rare', price: 17.62 },
    { setName: 'Battle Pack 3: Monster League', setCode: 'BP03-EN010', rarity: 'Common', price: 1.1 },
  ],
};

const blue: SearchCard = {
  name: 'Blue-Eyes White Dragon',
  printings: [
    { setName: 'Legend of Blue Eyes White Dragon', setCode: 'LOB-001', rarity: 'Ultra Rare', price: 120, price1st: 400 },
    { setName: 'Legend of Blue Eyes White Dragon', setCode: 'LOB-001', rarity: 'Secret Rare', price: 999 },
    { setName: 'Starter Deck: Kaiba', setCode: 'SDK-001', rarity: 'Ultra Rare', price: 20 },
  ],
};

const wizard: SearchCard = {
  name: 'Cyberse Wizard',
  printings: [
    { setName: 'Code of the Duelist', setCode: 'COTD-EN001', rarity: 'Super Rare', price: 0.2, price1st: 0.16 },
  ],
};

describe('printing type-ahead', () => {
  it('matches a few words across name, set code and rarity', () => {
    const jinzoHits = matchPrintings([jinzo, blue, wizard], 'jinzo psv secret');
    expect(jinzoHits.length).toBeGreaterThanOrEqual(1);
    expect(jinzoHits.every((h) => h.name === 'Jinzo')).toBe(true);
    expect(jinzoHits.every((h) => /PSV/i.test(h.setCode))).toBe(true);
    expect(jinzoHits.every((h) => /secret/i.test(h.rarity))).toBe(true);
    expect(jinzoHits.some((h) => h.setCode === 'PSV-000' && h.price1st === 675.83)).toBe(true);

    const bewd = matchPrintings([jinzo, blue, wizard], 'blue eyes lob ultra');
    expect(bewd).toHaveLength(1);
    expect(bewd[0]).toMatchObject({ name: 'Blue-Eyes White Dragon', setCode: 'LOB-001', rarity: 'Ultra Rare' });
  });

  it('does not treat "rare" as a match for Secret Rare or Ultra Rare', () => {
    const hits = matchPrintings([blue], 'blue eyes lob rare');
    expect(hits.some((h) => h.rarity === 'Ultra Rare' || h.rarity === 'Secret Rare')).toBe(false);
  });

  it('builds a fname query that drops rarity and set abbreviations', () => {
    expect(tokenizeQuery('jinzo psv secret')).toEqual(['jinzo', 'psv', 'secret']);
    expect(nameQueryOf('jinzo psv secret', ['PSV', 'LOB', 'COTD'])).toBe('jinzo');
    expect(nameQueryOf('blue eyes lob ultra', ['PSV', 'LOB', 'COTD'])).toBe('blue eyes');
  });
});

const card = (p: Partial<Card> & Pick<Card, 'id' | 'name'>): Card => ({
  number: '', rarity: '', price: null, owned: false, ...p,
});

const col = (id: string, kind: Collection['kind'], cards: Card[]): Collection => ({
  id, name: id, kind, source: 'test', cards,
});

describe('overall collection worth', () => {
  it('counts the same card+code+rarity+edition once across a binder and a set', () => {
    const printing = { id: 'PSV-000|secret rare', label: "Pharaoh's Servant", number: 'PSV-000', rarity: 'Secret Rare', price: 56.77, price1st: 675.83 };
    const inSet = card({
      id: 's1', name: 'Jinzo', number: 'PSV-000', rarity: 'Secret Rare', owned: true, price: 56.77,
      ownedPrinting: printing.id, printings: [printing],
    });
    const inBinder = card({
      id: 'b1', name: 'Jinzo', number: 'PSV-000', rarity: 'Secret Rare', owned: true, price: 56.77,
      ownedPrinting: printing.id, printings: [printing],
    });
    const first = card({
      id: 'b2', name: 'Jinzo', number: 'PSV-000', rarity: 'Secret Rare', owned: true, ownedEdition: '1st',
      ownedPrinting: printing.id, printings: [printing],
    });
    const other = card({
      id: 'b3', name: 'Jinzo', number: 'PSV-EN000', rarity: 'Secret Rare', owned: true, price: 17.62,
      ownedPrinting: 'PSV-EN000|secret rare',
      printings: [{ id: 'PSV-EN000|secret rare', label: '25th', number: 'PSV-EN000', rarity: 'Secret Rare', price: 17.62 }],
    });
    const unpriced = card({ id: 'b4', name: 'Mystery Token', number: 'X-001', rarity: 'Common', owned: true, price: null });

    const set = col('psv', 'set', [inSet]);
    const binder = col('az', 'binder', [inBinder, first, other, unpriced]);
    const worth = collectionWorth([set, binder]);
    expect(ownedIdentityKey(inSet, set)).toBe(ownedIdentityKey(inBinder, binder));
    expect(worth.owned).toBe(4); // shared unl Jinzo PSV-000, plus 1st, plus 25th, plus unpriced
    expect(worth.value).toBeCloseTo(56.77 + 675.83 + 17.62);
    expect(worth.missing).toBe(1);
  });

  it('uses the 1st Edition price when that copy is marked and listed', () => {
    const printing = { id: 'COTD-EN001|super rare', label: 'Code of the Duelist', number: 'COTD-EN001', rarity: 'Super Rare', price: 0.2, price1st: 0.16 };
    const c = card({
      id: '1', name: 'Cyberse Wizard', number: 'COTD-EN001', rarity: 'Super Rare', owned: true, ownedEdition: '1st',
      ownedPrinting: printing.id, printings: [printing],
    });
    expect(collectionWorth([col('p', 'binder', [c])]).value).toBeCloseTo(0.16);
  });
});
