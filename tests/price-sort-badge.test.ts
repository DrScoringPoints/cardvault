import { describe, expect, it } from 'vitest';
import type { Collection } from '../src/lib/types';
import { applyFilters, isPriceSort, itemsOf, sortPriceLabel, type Sort } from '../src/lib/filter';
import { priceFor } from '../src/lib/printings';
import { money } from '../src/lib/stats';

const col: Collection = {
  id: 'info', name: 'The Infinite Forbidden', kind: 'set', source: 'test', setCode: 'INFO', tcgDate: '2024-07-18',
  cards: [
    { id: 'a', number: 'INFO-EN001', name: 'A', rarity: 'Common', price: 0.25, owned: false },
    { id: 'b', number: 'INFO-EN002', name: 'B', rarity: 'Secret Rare', price: 12.5, owned: true },
    { id: 'c', number: 'INFO-EN003', name: 'C', rarity: 'Ultra Rare', price: null, owned: false },
    { id: 'd', number: 'INFO-EN004', name: 'D', rarity: 'Super Rare', price: 3, owned: false },
  ],
};

describe('vc50 price pop-up while sorted by Price', () => {
  it('pops prices only for the two Price sorts', () => {
    const sorts: Sort[] = ['price-desc', 'price-asc', 'number', 'rarity-desc', 'name', 'sheet', 'added-desc'];
    expect(sorts.filter(isPriceSort)).toEqual(['price-desc', 'price-asc']);
  });

  it('shows exactly the price the Price sort orders by, as $X.XX, and — when unpriced', () => {
    const items = itemsOf([col]);
    for (const it of items) {
      const p = priceFor(it.card, it.col);
      expect(sortPriceLabel(it)).toBe(p == null ? '—' : money(p));
    }
    expect(items.map(sortPriceLabel)).toEqual(['$0.25', '$12.50', '—', '$3.00']);
  });

  it('badge order matches the sorted order, with — cards last', () => {
    const items = itemsOf([col]);
    const base = { q: '', status: 'all' as const, rarity: '', groupBy: 'none' as const };
    expect(applyFilters(items, { ...base, sort: 'price-desc' }).map(sortPriceLabel)).toEqual(['$12.50', '$3.00', '$0.25', '—']);
    expect(applyFilters(items, { ...base, sort: 'price-asc' }).map(sortPriceLabel)).toEqual(['$0.25', '$3.00', '$12.50', '—']);
  });
});
