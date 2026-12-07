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

export interface SlotPos { page: number; slot: number }

export function slotIndex(pos: SlotPos): number {
  return (pos.page - 1) * SLOTS_PER_PAGE + (pos.slot - 1);
}

export function posFromIndex(i: number): SlotPos {
  return { page: Math.floor(i / SLOTS_PER_PAGE) + 1, slot: (i % SLOTS_PER_PAGE) + 1 };
}

/** Highest page a Move may target: one past the last built page or the set's page range. */
export function maxMovePage(pages: { page: number }[], pagesSpec?: string | null): number {
  const range = parsePageRange(pagesSpec);
  const last = Math.max(range?.end ?? 0, ...pages.map((p) => p.page), 1);
  return last + 1;
}

export function clampMoveTo(to: SlotPos, maxPage: number): SlotPos | null {
  const page = Math.floor(Number(to.page));
  const slot = Math.floor(Number(to.slot));
  if (!Number.isFinite(page) || page < 1 || !isValidSlot(1, slot)) return null;
  return { page: Math.min(page, maxPage), slot };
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
  if (!items.length && !parsePageRange(pagesSpec)) return [];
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

function occupancy(cards: Card[], layout: BinderPage[] | undefined, minLen: number): (Card | null)[] {
  const cells: (Card | null)[] = Array(Math.max(minLen, 0)).fill(null);
  const put = (page: number, slot: number, card: Card) => {
    const i = slotIndex({ page, slot });
    while (cells.length <= i) cells.push(null);
    if (!cells[i]) cells[i] = card;
  };
  if (layout?.length) {
    const byId = new Map(cards.map((c) => [c.id, c]));
    for (const p of layout) {
      p.pockets.forEach((it, i) => {
        if (!it) return;
        const card = byId.get(it.card.id);
        if (card) put(p.page, i + 1, card);
      });
    }
    return cells;
  }
  for (const c of cards) {
    const page = c.page, slot = c.slot;
    if (typeof page === 'number' && typeof slot === 'number' && isValidSlot(page, slot)) put(page, slot, c);
  }
  return cells;
}

/**
 * Insert the card in `from` at `to` like a real binder. Occupied targets push later
 * cards down one slot (page 1 slot 9 rolls to page 2 slot 1). The vacated slot
 * closes up. An empty pocket absorbs the ripple, so a gap stops the shift. Moving
 * onto an empty pocket just places the card there (and still closes the hole).
 * The target page is clamped to last page + 1 (or one past the set's page range).
 */
export function moveBinderSlot(cards: Card[], from: SlotPos, to: SlotPos, at: string, layout?: BinderPage[], pagesSpec?: string | null): Card[] {
  if (!isValidSlot(from.page, from.slot)) return cards;
  const pages = layout?.length ? layout : undefined;
  const cap = maxMovePage(pages ?? cards.filter((c) => isValidSlot(c.page, c.slot)).map((c) => ({ page: c.page! })), pagesSpec);
  const dest = clampMoveTo(to, cap);
  if (!dest) return cards;
  if (from.page === dest.page && from.slot === dest.slot) return cards;

  const fromI = slotIndex(from);
  const toI = slotIndex(dest);
  const cells = occupancy(cards, pages, Math.max(fromI, toI) + 1);
  const moving = cells[fromI];
  if (!moving) return cards;
  cells[fromI] = null;

  if (fromI < toI) {
    for (let i = fromI; i < toI; i++) cells[i] = cells[i + 1] ?? null;
    cells[toI] = moving;
  } else {
    let empty = -1;
    for (let i = toI; i < cells.length; i++) {
      if (cells[i] == null) { empty = i; break; }
    }
    if (empty < 0) {
      empty = cells.length;
      cells.push(null);
    }
    if (empty === toI) {
      cells[toI] = moving;
    } else {
      for (let i = empty; i > toI; i--) cells[i] = cells[i - 1];
      cells[toI] = moving;
    }
  }

  const placed = new Map<string, SlotPos>();
  cells.forEach((c, i) => { if (c) placed.set(c.id, posFromIndex(i)); });
  let changed = false;
  const next = cards.map((c) => {
    const pos = placed.get(c.id);
    if (!pos) return c;
    if (c.page === pos.page && c.slot === pos.slot) return c;
    changed = true;
    return { ...c, page: pos.page, slot: pos.slot, slotUpdatedAt: at };
  });
  return changed ? next : cards;
}
