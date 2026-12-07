import type { Item } from './filter';
import type { Card } from './types';

export const SLOTS_PER_PAGE = 9;

/** Starting and ending page from a range like "1-12", "27–38", or "p13-26". */
export function parsePageRange(pages?: string | null): { start: number; end: number } | null {
  const nums = [...(pages ?? '').matchAll(/(\d+)/g)].map((m) => Number(m[1])).filter((n) => n >= 1);
  if (!nums.length) return null;
  return { start: Math.min(...nums), end: Math.max(...nums) };
}

export function isValidSlot(page?: number, slot?: number): boolean {
  return typeof page === 'number' && typeof slot === 'number' && page >= 1 && slot >= 1 && slot <= SLOTS_PER_PAGE;
}

export interface BinderPage<T = Item> {
  page: number;
  pockets: (T | null)[];
}

function firstEmptyAfter(pages: BinderPage[], afterPage: number): { page: number; slot: number } {
  for (const p of pages) {
    if (p.page < afterPage) continue;
    const i = p.pockets.findIndex((x) => !x);
    if (i >= 0) return { page: p.page, slot: i + 1 };
  }
  const last = pages.length ? pages[pages.length - 1].page : afterPage;
  return { page: last + 1, slot: 1 };
}

/**
 * Lay cards onto 9-pocket pages. Cards with a sheet page/slot sit in that pocket;
 * the rest fill empty pockets after the last assigned or ranged page. Gaps inside
 * a set's page range stay visible so a card can be moved onto them.
 */
export function buildBinderPages(items: Item[], pagesSpec?: string | null): BinderPage[] {
  const placed = new Map<number, (Item | null)[]>();
  const loose: Item[] = [];
  const takePage = (page: number) => {
    const arr = placed.get(page) ?? Array<Item | null>(SLOTS_PER_PAGE).fill(null);
    placed.set(page, arr);
    return arr;
  };
  for (const it of items) {
    const page = it.card.page, slot = it.card.slot;
    if (typeof page === 'number' && typeof slot === 'number' && isValidSlot(page, slot)) {
      const arr = takePage(page);
      if (!arr[slot - 1]) { arr[slot - 1] = it; continue; }
    }
    loose.push(it);
  }
  const range = parsePageRange(pagesSpec);
  const numbers = [...placed.keys()];
  const start = range?.start ?? (numbers.length ? Math.min(...numbers) : 1);
  let end = Math.max(range?.end ?? 0, numbers.length ? Math.max(...numbers) : 0);
  if (end < start) end = start;
  for (let p = start; p <= end; p++) takePage(p);
  const pages: BinderPage[] = [...placed.entries()].sort((a, b) => a[0] - b[0]).map(([page, pockets]) => ({ page, pockets }));
  for (const it of loose) {
    const dest = firstEmptyAfter(pages, end);
    if (!pages.some((p) => p.page === dest.page)) {
      pages.push({ page: dest.page, pockets: Array<Item | null>(SLOTS_PER_PAGE).fill(null) });
    }
    const row = pages.find((p) => p.page === dest.page)!;
    row.pockets[dest.slot - 1] = it;
  }
  return pages;
}

export interface SlotPos { page: number; slot: number }

/** Swap or move the card in `from` into `to`. Occupied targets swap; empty targets leave a hole. */
export function moveBinderSlot(cards: Card[], from: SlotPos, to: SlotPos, at: string, layout?: BinderPage[]): Card[] {
  if (!isValidSlot(from.page, from.slot) || !isValidSlot(to.page, to.slot)) return cards;
  if (from.page === to.page && from.slot === to.slot) return cards;
  const occupant = (pos: SlotPos): Card | undefined => {
    if (layout) {
      const row = layout.find((p) => p.page === pos.page);
      const it = row?.pockets[pos.slot - 1];
      if (it) return cards.find((c) => c.id === it.card.id);
    }
    return cards.find((c) => c.page === pos.page && c.slot === pos.slot);
  };
  const a = occupant(from);
  if (!a) return cards;
  const b = occupant(to);
  return cards.map((c) => {
    if (c.id === a.id) return { ...c, page: to.page, slot: to.slot, slotUpdatedAt: at };
    if (b && c.id === b.id) return { ...c, page: from.page, slot: from.slot, slotUpdatedAt: at };
    return c;
  });
}
