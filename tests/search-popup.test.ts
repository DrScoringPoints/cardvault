import { describe, expect, it } from 'vitest';
import type { Collection } from '../src/lib/types';
import { mergeOnlineCards, rankSearchCards, searchCardPath, shouldOpenSearchPopup } from '../src/lib/search-popup';
import { foldName } from '../src/lib/name-search';

const blueEyes = [
  'Blue-Eyes White Dragon', 'Blue-Eyes Alternative White Dragon', 'Blue-Eyes Ultimate Dragon', 'Blue-Eyes Chaos MAX Dragon',
  'Blue-Eyes Shining Dragon', 'Blue-Eyes Toon Dragon', 'Blue-Eyes Twin Burst Dragon', 'Blue-Eyes Chaos Dragon',
  'Blue-Eyes Solid Dragon', 'Blue-Eyes Jet Dragon', 'Blue-Eyes Tyrant Dragon', 'Blue-Eyes Abyss Dragon',
  'Blue-Eyes Spirit Dragon', 'Blue-Eyes Alternative Ultimate Dragon', 'Deep-Eyes White Dragon', 'Dragon Spirit of White',
  'Dark Magician', 'Red-Eyes Black Dragon',
];

function setWith(id: string, code: string, names: string[]): Collection {
  return { id, name: id, kind: 'set', source: 'test', setCode: code, tcgDate: '2002-03-08',
    cards: names.map((n, i) => ({ id: `${id}:${i}`, number: `${code}-EN00${i + 1}`, name: n, rarity: 'Ultra Rare', price: 5 + i, owned: i === 0 })) };
}

const collections = [
  setWith('lob', 'LOB', ['Dark Magician', 'Blue-Eyes White Dragon']),
  setWith('sdy', 'SDY', ['Dark Magician']),
  setWith('bpt', 'BPT', ['Dark Magician']),
  setWith('blmm', 'BLMM', ['Dark Magician']),
];

describe('vc51 Search popup', () => {
  it('opens only on Search submit with a non-empty query, never while typing', () => {
    expect(shouldOpenSearchPopup('typing', 'blue eyes')).toBe(false);
    expect(shouldOpenSearchPopup('submit', 'blue eyes')).toBe(true);
    expect(shouldOpenSearchPopup('submit', '   ')).toBe(false);
  });

  it('returns 10-15 unique Blue-Eyes card names for "blue eyes"', () => {
    const hits = rankSearchCards('blue eyes', blueEyes, collections);
    expect(hits.length).toBeGreaterThanOrEqual(10);
    expect(hits.length).toBeLessThanOrEqual(15);
    expect(hits[0].name).toBe('Blue-Eyes White Dragon');
    expect(hits.every((h) => /blue/i.test(h.name))).toBe(true);
    expect(new Set(hits.map((h) => foldName(h.name))).size).toBe(hits.length);
  });

  it('collapses duplicate printings of the same card name (Dark Magician in LOB, SDY, BPT, BLMM) to one entry', () => {
    const hits = rankSearchCards('dark magician', ['Dark Magician', 'dark magician', 'Dark Magician Girl', 'Dark Magician of Chaos'], collections);
    expect(hits.filter((h) => foldName(h.name) === 'darkmagician')).toHaveLength(1);
    expect(hits[0].name).toBe('Dark Magician');
    const merged = mergeOnlineCards(hits, ['DARK MAGICIAN', 'Dark Magician the Dragon Knight'], 'dark magician');
    expect(merged.filter((h) => foldName(h.name) === 'darkmagician')).toHaveLength(1);
  });

  it('matches hyphen-insensitive and caps at 15', () => {
    const many = Array.from({ length: 30 }, (_, i) => `Blue-Eyes Test ${i}`);
    expect(rankSearchCards('blueeyes', many, []).length).toBe(15);
  });

  it('selecting a card opens the card page by name without touching collections', () => {
    const before = JSON.stringify(collections);
    expect(searchCardPath('Blue-Eyes White Dragon')).toBe('/card/Blue-Eyes%20White%20Dragon');
    expect(searchCardPath('Maxx "C"')).toBe('/card/' + encodeURIComponent('Maxx "C"'));
    expect(JSON.stringify(collections)).toBe(before);
  });

  it('sets are matched by code or partial name on the shelf filter', async () => {
    const { collectionMatchesFilter } = await import('../src/lib/dashboard-order');
    const lob = { ...collections[0], name: 'Legend of Blue Eyes White Dragon' };
    expect(collectionMatchesFilter(lob, 'LOB')).toBe(true);
    expect(collectionMatchesFilter(lob, 'blue eyes')).toBe(true);
    expect(collectionMatchesFilter(lob, 'metal raiders')).toBe(false);
  });
});
