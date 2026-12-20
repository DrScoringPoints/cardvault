import { useMemo, useState } from 'react';
import type { Card, Collection } from './types';
import { tokensMatchHay } from './name-search';
import { numberFor, priceFor, rarityFor } from './printings';
import { money } from './stats';
import { compareSetNumber, rarityRank } from './sort-prefs';

export interface Item { card: Card; col: Collection; idx: number }
export type Status = 'all' | 'owned' | 'needed';
export type Sort = 'sheet' | 'name' | 'price-desc' | 'price-asc' | 'number' | 'added-desc' | 'rarity-desc';
export type GroupBy = 'none' | 'set' | 'rarity' | 'collection';

/** Default collection/binder sort is set number (EN001, EN002…). */
export const COLLECTION_DEFAULT_SORT: Sort = 'number';

export interface FilterState { q: string; status: Status; rarity: string; sort: Sort; groupBy: GroupBy }

export function useFilters(initial: Partial<FilterState> = {}) {
  const [f, setF] = useState<FilterState>({ q: '', status: 'all', rarity: '', sort: 'sheet', groupBy: 'none', ...initial });
  return [f, (p: Partial<FilterState>) => setF((s) => ({ ...s, ...p }))] as const;
}

function validPrice(it: Item): number | null {
  const p = priceFor(it.card, it.col);
  return p != null && Number.isFinite(p) ? p : null;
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
  const byNumber = (a: Item, b: Item) =>
    compareSetNumber(numberFor(a.card, a.col), numberFor(b.card, b.col))
    || a.card.name.localeCompare(b.card.name, undefined, { sensitivity: 'base' });

  const cmp: Record<Sort, ((a: Item, b: Item) => number) | null> = {
    sheet: null,
    name: (a, b) => a.card.name.localeCompare(b.card.name, undefined, { sensitivity: 'base' }) || byNumber(a, b),
    number: byNumber,
    'rarity-desc': (a, b) => {
      const diff = rarityRank(rarityFor(b.card, b.col)) - rarityRank(rarityFor(a.card, a.col));
      return diff !== 0 ? diff : byNumber(a, b);
    },
    'price-desc': (a, b) => {
      const pa = validPrice(a);
      const pb = validPrice(b);
      if (pa != null && pb != null && pa !== pb) return pb - pa;
      if (pa != null && pb == null) return -1;
      if (pa == null && pb != null) return 1;
      return byNumber(a, b);
    },
    'price-asc': (a, b) => {
      const pa = validPrice(a);
      const pb = validPrice(b);
      if (pa != null && pb != null && pa !== pb) return pa - pb;
      if (pa != null && pb == null) return -1;
      if (pa == null && pb != null) return 1;
      return byNumber(a, b);
    },
    // Newest owned first; unowned cards (and any with no date) after.
    'added-desc': (a, b) => (b.card.owned && b.card.addedAt ? b.card.addedAt : '').localeCompare(a.card.owned && a.card.addedAt ? a.card.addedAt : ''),
  };
  const c = cmp[f.sort];
  if (c) out = [...out].sort(c);
  return out;
}

export function useFiltered(items: Item[], f: FilterState) {
  return useMemo(() => applyFilters(items, f), [items, f]);
}

export const itemsOf = (cols: Collection[]): Item[] => cols.flatMap((col) => col.cards.map((card, idx) => ({ card, col, idx })));

/** True for the two Price sorts, which pop the price up on every card tile. */
export const isPriceSort = (sort: Sort): boolean => sort === 'price-desc' || sort === 'price-asc';

/** The price the Price sort uses for this card (priceFor), as $X.XX, or — when the card has no price yet. */
export function sortPriceLabel(it: Item): string {
  const p = priceFor(it.card, it.col);
  return p != null && Number.isFinite(p) ? money(p) : '—';
}

/** vc57: the A to Z binder opens on Owned cards; while a search is typed every match shows (owned and needed) with its status. */
export const AZ_DEFAULT_STATUS: Status = 'owned';
export function azEffectiveStatus(status: Status, q: string): Status {
  return q.trim() ? 'all' : status;
}
