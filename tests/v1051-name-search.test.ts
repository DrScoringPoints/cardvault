import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyFilters, itemsOf } from '../src/lib/filter';
import { fnameQueryVariants, foldName, nameMatchesQuery, rankNameHits, tokensMatchHay } from '../src/lib/name-search';
import { matchPrintings, nameQueryOf, type SearchCard } from '../src/lib/printing-search';
import type { Card, Collection } from '../src/lib/types';

const five: SearchCard = {
  name: 'Five-Headed Dragon',
  printings: [
    { setName: 'Gold Series', setCode: 'GLD1-EN023', rarity: 'Gold Rare', price: 1 },
    { setName: 'Legendary Collection', setCode: 'LC01-EN005', rarity: 'Ultra Rare', price: 2 },
  ],
};

const xyz: SearchCard = {
  name: 'XYZ-Dragon Cannon',
  printings: [
    { setName: "Magician's Force", setCode: "MFC-006", rarity: "Ultra Rare", price: 8 },
  ],
};

const fiveQueries = ['five-headed dragon', 'five headed dragon', 'fiveheaded', 'Five-Headed Dragon'];
const xyzQueries = ['xyz-dragon cannon', 'xyz dragon cannon', 'xyzdragoncannon', 'XYZ-Dragon Cannon'];

describe('foldName / nameMatchesQuery', () => {
  it('treats hyphens, spaces and punctuation as equal and ignores case', () => {
    const folded = 'fiveheadeddragon';
    expect(foldName('Five-Headed Dragon')).toBe(folded);
    expect(foldName('five-headed dragon')).toBe(folded);
    expect(foldName('five headed dragon')).toBe(folded);
    expect(foldName('fiveheaded')).toBe('fiveheaded');
    expect(foldName("Jack's Knight")).toBe('jacksknight');
    expect(foldName('jacks knight')).toBe('jacksknight');
    expect(foldName('D/D/D')).toBe('ddd');
  });

  it('finds Five-Headed Dragon and XYZ-Dragon Cannon under every listed query', () => {
    for (const q of fiveQueries) expect(nameMatchesQuery('Five-Headed Dragon', q), q).toBe(true);
    for (const q of xyzQueries) expect(nameMatchesQuery('XYZ-Dragon Cannon', q), q).toBe(true);
    expect(nameMatchesQuery('Five-Headed Dragon', 'xyz-dragon cannon')).toBe(false);
    expect(nameMatchesQuery('Blue-Eyes White Dragon', 'blue eyes')).toBe(true);
    expect(nameMatchesQuery("Jack's Knight", 'jacks knight')).toBe(true);
  });
});

describe('rankNameHits', () => {
  const names = [
    'Five-Headed Dragon',
    'Five-Headed Link Dragon',
    'XYZ-Dragon Cannon',
    'VWXYZ-Dragon Catapult Cannon',
    'Blue-Eyes White Dragon',
    "Jack's Knight",
  ];

  it('ranks Five-Headed Dragon first for fiveheaded / five headed / five-headed dragon', () => {
    for (const q of ['fiveheaded', 'five headed dragon', 'five-headed dragon']) {
      expect(rankNameHits(names, q)[0], q).toBe('Five-Headed Dragon');
    }
    // A compact prefix also hits Five-Headed Link Dragon; the full name is an exact fold and stays first.
    expect(rankNameHits(names, 'fiveheaded')).toContain('Five-Headed Link Dragon');
  });

  it('ranks XYZ-Dragon Cannon first for xyz-dragon cannon and xyz dragon cannon', () => {
    for (const q of ['xyz-dragon cannon', 'xyz dragon cannon', 'xyzdragoncannon']) {
      const hits = rankNameHits(names, q);
      expect(hits[0], q).toBe('XYZ-Dragon Cannon');
    }
  });
});

describe('bundled card name list', () => {
  const snap = JSON.parse(readFileSync(new URL('../public/card-names.json', import.meta.url), 'utf8')) as { names: string[] };

  it('includes the hyphenated cards Devin could not find by name', () => {
    expect(snap.names).toContain('Five-Headed Dragon');
    expect(snap.names).toContain('XYZ-Dragon Cannon');
  });

  it('resolves every listed query against the real name list', () => {
    for (const q of fiveQueries) {
      expect(rankNameHits(snap.names, q)[0], q).toBe('Five-Headed Dragon');
    }
    for (const q of xyzQueries) {
      expect(rankNameHits(snap.names, q)[0], q).toBe('XYZ-Dragon Cannon');
    }
  });
});

describe('add-to-binder matchPrintings and nameQueryOf', () => {
  it('keeps hyphenated name words in the fname query (does not treat them as set codes)', () => {
    expect(nameQueryOf('five-headed dragon', ['PSV', 'LOB'])).toBe('five-headed dragon');
    expect(nameQueryOf('xyz-dragon cannon', ['MFC'])).toBe('xyz-dragon cannon');
    expect(nameQueryOf('jinzo psv secret', ['PSV', 'LOB'])).toBe('jinzo');
    expect(nameQueryOf('jinzo psv-000 secret', ['PSV'])).toBe('jinzo');
  });

  it('matches every listed query to the right printings', () => {
    for (const q of fiveQueries) {
      const hits = matchPrintings([five, xyz], q);
      expect(hits.length, q).toBeGreaterThan(0);
      expect(hits.every((h) => h.name === 'Five-Headed Dragon'), q).toBe(true);
    }
    for (const q of xyzQueries) {
      const hits = matchPrintings([five, xyz], q);
      expect(hits.length, q).toBeGreaterThan(0);
      expect(hits.every((h) => h.name === 'XYZ-Dragon Cannon'), q).toBe(true);
    }
  });
});

describe('collection / need-list / search filters', () => {
  const col: Collection = {
    id: 'binder', name: 'Personal Binder', kind: 'custom', source: 'test',
    cards: [
      { id: 'a', name: 'Five-Headed Dragon', number: 'GLD1-EN023', rarity: 'Gold Rare', price: 1, owned: true },
      { id: 'b', name: 'XYZ-Dragon Cannon', number: 'MFC-006', rarity: 'Ultra Rare', price: 8, owned: true },
    ] as Card[],
  };
  const items = itemsOf([col]);

  it('finds the cards by hyphen, spaces, or compacted letters', () => {
    for (const q of fiveQueries) {
      const hits = applyFilters(items, { q, status: 'all', rarity: '', sort: 'sheet', groupBy: 'none' });
      expect(hits.map((h) => h.card.name), q).toEqual(['Five-Headed Dragon']);
    }
    for (const q of xyzQueries) {
      const hits = applyFilters(items, { q, status: 'all', rarity: '', sort: 'sheet', groupBy: 'none' });
      expect(hits.map((h) => h.card.name), q).toEqual(['XYZ-Dragon Cannon']);
    }
  });

  it('still allows a name word plus a set code', () => {
    expect(tokensMatchHay('Five-Headed Dragon GLD1-EN023 Gold Rare', 'fiveheaded gld1')).toBe(true);
    const hits = applyFilters(items, { q: 'fiveheaded gld1', status: 'all', rarity: '', sort: 'sheet', groupBy: 'none' });
    expect(hits.map((h) => h.card.name)).toEqual(['Five-Headed Dragon']);
  });
});

describe('fnameQueryVariants', () => {
  it('tries the hyphen placement the official name actually uses', () => {
    const five = fnameQueryVariants('five headed dragon');
    expect(five[0]).toBe('five headed dragon');
    expect(five).toContain('five-headed dragon');
    expect(fnameQueryVariants('xyz dragon cannon')).toContain('xyz-dragon cannon');
    expect(fnameQueryVariants('five-headed dragon')).toContain('five-headed dragon');
  });
});
