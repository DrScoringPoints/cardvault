import { beforeEach, describe, expect, it } from 'vitest';
import type { Collection } from '../src/lib/types';
import { applyFilters, COLLECTION_DEFAULT_SORT, itemsOf } from '../src/lib/filter';
import { buildEraDrawers } from '../src/lib/vault-eras';
import {
  compareSetNumber,
  DEFAULT_BINDER_SORT,
  DEFAULT_BINDER_SORT_KEY,
  DEFAULT_SET_SORT_KEY,
  DEFAULT_VAULT_SET_SORT,
  getDefaultBinderSort,
  getDefaultSetSort,
  rarityRank,
  setDefaultBinderSort,
  setDefaultSetSort,
  sortVaultSets,
} from '../src/lib/sort-prefs';

function mkStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
}

function mkSet(id: string, name: string, setCode: string, tcgDate: string, owned: number, total: number): Collection {
  const cards = Array.from({ length: total }, (_, i) => ({
    id: `${id}:${i + 1}`,
    number: `${setCode}-${String(i + 1).padStart(3, '0')}`,
    name: `Card ${i + 1}`,
    rarity: 'Common', price: null,
    owned: i < owned,
  }));
  return { id, name, kind: 'set', source: 'test', setCode, tcgDate, cards };
}

describe('vc49 default sorting & temporary overrides', () => {
  beforeEach(() => {
    const store = mkStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true, writable: true });
  });

  it('defaults to release-desc for sets and set-number for binders/collections', () => {
    expect(DEFAULT_VAULT_SET_SORT).toBe('release-desc');
    expect(DEFAULT_BINDER_SORT).toBe('number');
    expect(COLLECTION_DEFAULT_SORT).toBe('number');
    expect(getDefaultSetSort()).toBe('release-desc');
    expect(getDefaultBinderSort()).toBe('number');

    // Invalid stored values fall back cleanly to defaults
    localStorage.setItem(DEFAULT_SET_SORT_KEY, 'bogus');
    localStorage.setItem(DEFAULT_BINDER_SORT_KEY, 'bogus');
    expect(getDefaultSetSort()).toBe('release-desc');
    expect(getDefaultBinderSort()).toBe('number');
  });

  it('persists Settings defaults in localStorage without temporary sorts overwriting them', () => {
    setDefaultSetSort('name-asc');
    setDefaultBinderSort('rarity-desc');
    expect(localStorage.getItem(DEFAULT_SET_SORT_KEY)).toBe('name-asc');
    expect(localStorage.getItem(DEFAULT_BINDER_SORT_KEY)).toBe('rarity-desc');
    expect(getDefaultSetSort()).toBe('name-asc');
    expect(getDefaultBinderSort()).toBe('rarity-desc');

    // Running temporary sorts does NOT modify stored defaults
    const sets = [
      mkSet('lob', 'Legend of Blue Eyes', 'LOB', '2002-03-08', 1, 10),
      mkSet('info', 'The Infinite Forbidden', 'INFO', '2024-07-18', 5, 10),
    ];
    sortVaultSets(sets, 'code-asc');
    buildEraDrawers(sets, 'completion-desc');
    applyFilters(itemsOf([sets[0]]), { q: '', status: 'all', rarity: '', sort: 'price-desc', groupBy: 'none' });

    expect(getDefaultSetSort()).toBe('name-asc');
    expect(getDefaultBinderSort()).toBe('rarity-desc');
  });

  it('sorts vault sets by release-desc, release-asc, name-asc, completion-desc, and code-asc with deterministic date fallbacks', () => {
    const sets = [
      mkSet('psv', "Pharaoh's Servant", 'PSV', '2002-10-20', 2, 10),       // 20%
      mkSet('lob', 'Legend of Blue Eyes', 'LOB', '2002-03-08', 5, 10),     // 50%
      mkSet('info', 'The Infinite Forbidden', 'INFO', '2024-07-18', 5, 10), // 50%, newer tiebreak
      mkSet('agov', 'Age of Overlord', 'AGOV', '2023-10-20', 10, 10),       // 100%
      mkSet('nodate', 'Mystery Promo', 'ZZZ', '', 0, 10),                   // no date
    ];

    // Default release-desc: newest first, dateless last
    expect(sortVaultSets(sets, 'release-desc').map((s) => s.id)).toEqual(['info', 'agov', 'psv', 'lob', 'nodate']);
    // release-asc: oldest first, dateless still last
    expect(sortVaultSets(sets, 'release-asc').map((s) => s.id)).toEqual(['lob', 'psv', 'agov', 'info', 'nodate']);
    // name-asc: A-Z
    expect(sortVaultSets(sets, 'name-asc').map((s) => s.id)).toEqual(['agov', 'lob', 'nodate', 'psv', 'info']);
    // completion-desc: % owned descending, tiebreak by newest release date
    expect(sortVaultSets(sets, 'completion-desc').map((s) => s.id)).toEqual(['agov', 'info', 'lob', 'psv', 'nodate']);
    // code-asc: set code A-Z
    expect(sortVaultSets(sets, 'code-asc').map((s) => s.id)).toEqual(['agov', 'info', 'lob', 'psv', 'nodate']);

    // buildEraDrawers defaults to release-desc and honors explicit sort overrides
    const modernDesc = buildEraDrawers(sets).find((d) => d.era.id === 'modern')!;
    expect(modernDesc.collections.map((c) => c.id)).toEqual(['info', 'agov']);
    const modernAsc = buildEraDrawers(sets, 'release-asc').find((d) => d.era.id === 'modern')!;
    expect(modernAsc.collections.map((c) => c.id)).toEqual(['agov', 'info']);
  });

  it('sorts binder/collection cards by numeric set number, rarity hierarchy, price high/low (unpriced last), and name A-Z', () => {
    const col: Collection = {
      id: 'lob',
      name: 'Legend of Blue Eyes',
      kind: 'set',
      source: 'test',
      setCode: 'LOB',
      tcgDate: '2002-03-08',
      cards: [
        { id: 'c100', number: 'LOB-100', name: 'Zeta Dragon', rarity: 'Common', price: 0.10, owned: true },
        { id: 'c010', number: 'LOB-010', name: 'Alpha Knight', rarity: 'Ultra Rare', price: 12.50, owned: true },
        { id: 'c002', number: 'LOB-002', name: 'Mystical Elf', rarity: 'Super Rare', price: null, owned: false },
        { id: 'c001', number: 'LOB-001', name: 'Blue-Eyes White Dragon', rarity: 'Quarter Century Secret Rare', price: 120.00, owned: true },
        { id: 'c005', number: 'LOB-005', name: 'Dark Hole', rarity: 'Secret Rare', price: 35.00, owned: false },
        { id: 'c003', number: 'LOB-003', name: 'Ghost Ogre', rarity: 'Ghost Rare', price: null, owned: false },
      ],
    };
    const items = itemsOf([col]);

    // Numeric set number: 001 < 002 < 003 < 005 < 010 < 100
    expect(compareSetNumber('LOB-002', 'LOB-010')).toBeLessThan(0);
    expect(compareSetNumber('LOB-010', 'LOB-100')).toBeLessThan(0);
    expect(
      applyFilters(items, { q: '', status: 'all', rarity: '', sort: 'number', groupBy: 'none' }).map((i) => i.card.number),
    ).toEqual(['LOB-001', 'LOB-002', 'LOB-003', 'LOB-005', 'LOB-010', 'LOB-100']);

    // Rarity hierarchy: QCR > Starlight > Ghost > Collector's > Ultimate > Secret > Ultra > Super > Rare > Common
    expect(rarityRank('Quarter Century Secret Rare')).toBeGreaterThan(rarityRank('Starlight Rare'));
    expect(rarityRank('Starlight Rare')).toBeGreaterThan(rarityRank('Ghost Rare'));
    expect(rarityRank('Ghost Rare')).toBeGreaterThan(rarityRank("Collector's Rare"));
    expect(rarityRank("Collector's Rare")).toBeGreaterThan(rarityRank('Ultimate Rare'));
    expect(rarityRank('Ultimate Rare')).toBeGreaterThan(rarityRank('Secret Rare'));
    expect(rarityRank('Secret Rare')).toBeGreaterThan(rarityRank('Ultra Rare'));
    expect(rarityRank('Ultra Rare')).toBeGreaterThan(rarityRank('Super Rare'));
    expect(rarityRank('Super Rare')).toBeGreaterThan(rarityRank('Rare'));
    expect(rarityRank('Rare')).toBeGreaterThan(rarityRank('Common'));

    expect(
      applyFilters(items, { q: '', status: 'all', rarity: '', sort: 'rarity-desc', groupBy: 'none' }).map((i) => i.card.id),
    ).toEqual(['c001', 'c003', 'c005', 'c010', 'c002', 'c100']);

    // Price high -> low: priced descending, unpriced at bottom (tiebreak by set number)
    expect(
      applyFilters(items, { q: '', status: 'all', rarity: '', sort: 'price-desc', groupBy: 'none' }).map((i) => i.card.id),
    ).toEqual(['c001', 'c005', 'c010', 'c100', 'c002', 'c003']);

    // Price low -> high: priced ascending, unpriced still at bottom
    expect(
      applyFilters(items, { q: '', status: 'all', rarity: '', sort: 'price-asc', groupBy: 'none' }).map((i) => i.card.id),
    ).toEqual(['c100', 'c010', 'c005', 'c001', 'c002', 'c003']);

    // Name A-Z
    expect(
      applyFilters(items, { q: '', status: 'all', rarity: '', sort: 'name', groupBy: 'none' }).map((i) => i.card.name),
    ).toEqual(['Alpha Knight', 'Blue-Eyes White Dragon', 'Dark Hole', 'Ghost Ogre', 'Mystical Elf', 'Zeta Dragon']);
  });
});
