import { useMemo, useState } from 'react';
import type { Card, Collection } from './types';

export interface Item { card: Card; col: Collection; idx: number }
export type Status = 'all' | 'owned' | 'needed';
export type Sort = 'sheet' | 'name' | 'price-desc' | 'price-asc' | 'number';
export type GroupBy = 'none' | 'set' | 'rarity' | 'collection';

export interface FilterState { q: string; status: Status; rarity: string; sort: Sort; groupBy: GroupBy }

export function useFilters(initial: Partial<FilterState> = {}) {
  const [f, setF] = useState<FilterState>({ q: '', status: 'all', rarity: '', sort: 'sheet', groupBy: 'none', ...initial });
  return [f, (p: Partial<FilterState>) => setF((s) => ({ ...s, ...p }))] as const;
}

export function applyFilters(items: Item[], f: FilterState): Item[] {
  const q = f.q.trim().toLowerCase();
  const terms = q ? q.split(/\s+/) : [];
  let out = items.filter(({ card, col }) => {
    if (f.status === 'owned' && !card.owned) return false;
    if (f.status === 'needed' && card.owned) return false;
    if (f.rarity && card.rarity !== f.rarity) return false;
    if (terms.length) {
      const hay = `${card.name} ${card.number} ${card.rarity} ${card.set ?? ''} ${card.group ?? ''} ${col.name}`.toLowerCase();
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
  const cmp: Record<Sort, ((a: Item, b: Item) => number) | null> = {
    sheet: null,
    name: (a, b) => a.card.name.localeCompare(b.card.name),
    number: (a, b) => a.card.number.localeCompare(b.card.number, undefined, { numeric: true }),
    'price-desc': (a, b) => (b.card.price ?? -1) - (a.card.price ?? -1),
    'price-asc': (a, b) => (a.card.price ?? Infinity) - (b.card.price ?? Infinity),
  };
  const c = cmp[f.sort];
  if (c) out = [...out].sort(c);
  return out;
}

export function useFiltered(items: Item[], f: FilterState) {
  return useMemo(() => applyFilters(items, f), [items, f]);
}

export const itemsOf = (cols: Collection[]): Item[] => cols.flatMap((col) => col.cards.map((card, idx) => ({ card, col, idx })));
