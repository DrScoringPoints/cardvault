import { describe, expect, it } from 'vitest';
import { absorbAliasCollections } from '../src/lib/catalog';
import { matchPrintings, type SearchCard } from '../src/lib/printing-search';
import { consolidatedCodeMap, matchSets, setPath } from '../src/lib/set-search';
import type { Card, Collection } from '../src/lib/types';

const card = (p: Partial<Card> & Pick<Card, 'id' | 'name' | 'number'>): Card => ({
  rarity: 'Common', price: 0.2, owned: false, ...p,
});
const col = (p: Partial<Collection> & Pick<Collection, 'id' | 'name' | 'kind'>): Collection => ({
  source: 'test', cards: [], ...p,
});

describe('set code search', () => {
  const betb = col({ id: 'beyond-the-brave', name: 'Beyond the Brave', kind: 'set', setCode: 'BETB', origin: 'catalog',
    cards: [card({ id: 'b1', name: 'Heroic Envoy', number: 'BETB-EN001', rarity: 'Ultra Rare' })] });
  const lob = col({ id: 'legend-of-blue-eyes-white-dragon', name: 'Legend of Blue Eyes White Dragon', kind: 'set', setCode: 'LOB' });
  const srl = col({ id: 'spell-ruler', name: 'Spell Ruler', kind: 'set', setCode: 'SRL', origin: 'catalog' });
  const promos = col({ id: 'promos', name: 'Promo cards', kind: 'custom',
    cards: [
      card({ id: 'l1', name: 'Dark Magician', number: 'LART-EN001', rarity: 'Ultra Rare', owned: true }),
      card({ id: 'l2', name: 'Blue-Eyes White Dragon', number: 'LART-EN002', rarity: 'Ultra Rare' }),
      card({ id: 'w1', name: 'Token', number: 'WCS-EN001', rarity: 'Common' }),
    ] });
  const az = col({ id: 'a-z', name: 'A-Z Binder', kind: 'binder',
    cards: [card({ id: 'a1', name: 'Dark Magician', number: 'LART-EN001', owned: true }), card({ id: 'a2', name: 'Heroic Envoy', number: 'BETB-EN001' })] });
  const list = [betb, lob, srl, promos, az];

  it('BETB, betb and a prefix open Beyond the Brave', () => {
    for (const q of ['BETB', 'betb', 'Betb', 'BET']) {
      const hits = matchSets(q, list);
      expect(hits[0]).toMatchObject({ id: 'beyond-the-brave', name: 'Beyond the Brave', setCode: 'BETB', via: 'official' });
      expect(setPath(hits[0])).toBe('/c/beyond-the-brave');
    }
  });

  it('LOB and psv-style official codes, and MRL as the Spell Ruler alias', () => {
    expect(matchSets('LOB', list)[0].id).toBe('legend-of-blue-eyes-white-dragon');
    expect(matchSets('mrl', list)[0]).toMatchObject({ id: 'spell-ruler', setCode: 'MRL', via: 'alias' });
    expect(matchSets('ash blossom', list)).toEqual([]);
    // 1.0.5.9: a word from the collection name suggests that collection (Devin, Dec 9-10), marked via 'name'.
    expect(matchSets('blue eyes', list).map((h) => h.via)).toEqual(['name']);
  });

  it('LART goes to the promo collection that holds those cards, filtered on the code', () => {
    const hits = matchSets('lart', list);
    expect(hits[0]).toMatchObject({ id: 'promos', name: 'Promo cards', setCode: 'LART', via: 'contained' });
    expect(setPath(hits[0])).toBe('/c/promos?q=LART');
    // A-Z also has a LART card, but the dedicated collection wins
    expect(hits.every((h) => h.id !== 'a-z' || hits[0].id === 'promos')).toBe(true);
  });

  it('lists every folded source code on its home collection', () => {
    expect(consolidatedCodeMap(list)).toEqual([
      { id: 'promos', name: 'Promo cards', codes: ['LART', 'WCS'] },
    ]);
  });

  it('a full or partial card number matches only those printings, not every card in the set', () => {
    const cards: SearchCard[] = [
      { name: 'Heroic Envoy', printings: [{ setName: 'Beyond the Brave', setCode: 'BETB-EN001', rarity: 'Ultra Rare', price: 1 }] },
      { name: 'Other Hero', printings: [{ setName: 'Beyond the Brave', setCode: 'BETB-EN100', rarity: 'Common', price: 0.2 }] },
    ];
    expect(matchPrintings(cards, 'BETB-EN001').map((h) => h.setCode)).toEqual(['BETB-EN001']);
    expect(matchPrintings(cards, 'betb-en0').map((h) => h.setCode)).toEqual(['BETB-EN001']);
    expect(matchPrintings(cards, 'BETB').map((h) => h.setCode).sort()).toEqual(['BETB-EN001', 'BETB-EN100']);
  });
});

describe('F1 absorbAliasCollections keeps Magic Ruler-only ticks', () => {
  it('moves an unmatched MRL-E103 tick onto Spell Ruler and is safe to run twice', () => {
    const magic: Collection = col({
      id: 'magic-ruler', name: 'Magic Ruler', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'MRL', cardsLoaded: true,
      cards: [
        card({ id: 'm:0', number: 'MRL-078', name: 'Banisher of the Light', rarity: 'Super Rare', owned: true, ownedUpdatedAt: 't1' }),
        card({ id: 'm:1', number: 'MRL-E103', name: 'Beaver Warrior', rarity: 'Common', owned: true, ownedUpdatedAt: 't1' }),
        card({ id: 'm:2', number: 'MRL-051', name: 'Black Illusion Ritual', rarity: 'Super Rare', owned: true, ownedUpdatedAt: 't1' }),
        card({ id: 'm:3', number: 'MRL-002', name: 'Ameba', rarity: 'Rare', owned: false }),
      ],
    });
    const spell: Collection = col({
      id: 'spell-ruler', name: 'Spell Ruler', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'SRL', cardsLoaded: true,
      cards: [
        card({ id: 's:0', number: 'SRL-078', name: 'Banisher of the Light', rarity: 'Super Rare' }),
        card({ id: 's:1', number: 'SRL-051', name: 'Black Illusion Ritual', rarity: 'Super Rare' }),
        card({ id: 's:2', number: 'SRL-010', name: 'Ameba', rarity: 'Rare', owned: true, ownedUpdatedAt: 't0' }),
      ],
    });
    const cols = [magic, spell];
    expect(absorbAliasCollections(cols)).toBe(true);
    expect(cols.map((c) => c.name)).toEqual(['Spell Ruler']);
    const byNum = Object.fromEntries(cols[0].cards.map((c) => [c.number, c]));
    expect(byNum['SRL-078']).toMatchObject({ owned: true, ownedPrinting: 'mrl' });
    expect(byNum['SRL-051']).toMatchObject({ owned: true, ownedPrinting: 'mrl' });
    expect(byNum['MRL-E103']).toMatchObject({ name: 'Beaver Warrior', owned: true, ownedPrinting: 'mrl' });
    expect(byNum['SRL-010'].owned).toBe(true);
    const again = absorbAliasCollections(cols);
    expect(again).toBe(false);
    expect(cols).toHaveLength(1);
    expect(cols[0].cards.filter((c) => c.owned).map((c) => c.number).sort()).toEqual(['MRL-E103', 'SRL-010', 'SRL-051', 'SRL-078']);
  });
});
