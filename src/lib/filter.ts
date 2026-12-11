import { useMemo, useState } from 'react';
import type { Card, Collection } from './types';
import { tokensMatchHay } from './name-search';
import { numberFor, priceFor, rarityFor } from './printings';
import { AZ_ID, azOrder } from './az-binder';

export interface Item { card: Card; col: Collection; idx: number }
export type Status = 'all' | 'owned' | 'needed';
export type Sort = 'sheet' | 'name' | 'price-desc' | 'price-asc' | 'number' | 'added-desc';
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
    if (f.rarity && rarityFor(card, col) !== f.rarity) return false;
    if (terms.length) {
      const extras = (card.printings ?? []).map((p) => `${p.number} ${p.label} ${p.rarity}`).join(' ');
      const hay = `${card.name} ${numberFor(card, col)} ${card.number} ${rarityFor(card, col)} ${card.rarity} ${card.set ?? ''} ${card.group ?? ''} ${col.name} ${extras}`;
      if (!tokensMatchHay(hay, f.q)) return false;
    }
    return true;
  });
  const cmp: Record<Sort, ((a: Item, b: Item) => number) | null> = {
    sheet: null,
    name: (a, b) => a.card.name.localeCompare(b.card.name),
    number: (a, b) => numberFor(a.card, a.col).localeCompare(numberFor(b.card, b.col), undefined, { numeric: true }),
    'price-desc': (a, b) => (priceFor(b.card, b.col) ?? -1) - (priceFor(a.card, a.col) ?? -1),
    'price-asc': (a, b) => (priceFor(a.card, a.col) ?? Infinity) - (priceFor(b.card, b.col) ?? Infinity),
    // Newest owned first; unowned cards (and any with no date) after.
    'added-desc': (a, b) => (b.card.owned && b.card.addedAt ? b.card.addedAt : '').localeCompare(a.card.owned && a.card.addedAt ? a.card.addedAt : ''),
  };
  const c = cmp[f.sort];
  if (c) out = [...out].sort(c);
  else out = defaultOrder(out, cmp.number!);
  return out;
}

/**
 * Default ("sheet") order inside one collection: the A-Z binder rule (owned first in the order they were got, then
 * unowned by set and name), and set number order on a set page (a fetched list can arrive out of order).
 */
function defaultOrder(items: Item[], byNumber: (a: Item, b: Item) => number): Item[] {
  if (!items.length) return items;
  const col = items[0].col;
  if (!items.every((x) => x.col === col)) return items;
  if (col.id === AZ_ID) return azOrder(items);
  if (col.kind === 'set') return [...items].sort((a, b) => byNumber(a, b) || a.idx - b.idx);
  return items;
}

export function useFiltered(items: Item[], f: FilterState) {
  return useMemo(() => applyFilters(items, f), [items, f]);
}

export const itemsOf = (cols: Collection[]): Item[] => cols.flatMap((col) => col.cards.map((card, idx) => ({ card, col, idx })));
