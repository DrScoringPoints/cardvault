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

/**
 * Highest page a Move may target. A set with a page range (for example "1-12")
 * stays inside that range so overflow does not land on the next set's first
 * page in the same trunk. Binders without a range may still grow one page past
 * the last used page. Already-used pages past a range stay reachable.
 */
export function maxMovePage(pages: { page: number }[], pagesSpec?: string | null): number {
  const range = parsePageRange(pagesSpec);
  const lastUsed = Math.max(...pages.map((p) => p.page), 1);
  if (range) return Math.max(range.end, lastUsed);
  return lastUsed + 1;
}

/** Accept a Move target only when page and slot are whole numbers in range. Does not clamp. */
export function clampMoveTo(to: SlotPos, maxPage: number): SlotPos | null {
  const page = typeof to.page === 'number' ? to.page : Number(to.page);
  const slot = typeof to.slot === 'number' ? to.slot : Number(to.slot);
  if (!Number.isInteger(page) || !Number.isInteger(slot)) return null;
  if (page < 1 || page > maxPage || !isValidSlot(1, slot)) return null;
  return { page, slot };
}

/** Parse page/slot text from the Move dialog. Rejects fractions and out-of-range values instead of clamping. */
export function parseMoveTo(pageRaw: string, slotRaw: string, maxPage: number): { ok: SlotPos } | { error: string } {
  const pageStr = pageRaw.trim();
  const slotStr = slotRaw.trim();
  if (!/^\d+$/.test(pageStr) || (slotStr !== '' && !/^\d+$/.test(slotStr))) {
    return { error: `Enter a whole page number from 1 to ${maxPage}.` };
  }
  const page = Number(pageStr);
  const slot = Number(slotStr || '0');
  if (!isValidSlot(1, slot)) return { error: `Slot must be a whole number from 1 to ${SLOTS_PER_PAGE}.` };
  if (page < 1 || page > maxPage) return { error: `Page must be between 1 and ${maxPage}.` };
  return { ok: { page, slot } };
}

function firstEmptyIn(pages: BinderPage[], fromPage = 0): SlotPos | null {
  for (const p of pages) {
    if (p.page < fromPage) continue;
    const i = p.pockets.findIndex((x) => !x);
    if (i >= 0) return { page: p.page, slot: i + 1 };
  }
  return null;
}

/**
 * Lay cards onto 9-pocket pages. Cards with a saved page/slot sit in that pocket;
 * the rest fill empty pockets from the start of the set's page range (or page 1),
 * not after the end of the range. Gaps inside a range stay visible so a card can
 * be moved onto them. A ranged set does not grow past its last page.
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
    let dest = firstEmptyIn(pages, start);
    if (!dest) {
      if (range) break;
      const last = pages.length ? pages[pages.length - 1].page : start;
      dest = { page: last + 1, slot: 1 };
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
 * The target page must already be in range: a set with a page range stays inside
 * it, and an unranged binder may use one page past the last used page. Always
 * pass the full (unfiltered) layout so a search or filter cannot hide occupants.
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
  const limit = cap * SLOTS_PER_PAGE;
  const cells = occupancy(cards, pages, Math.max(fromI, toI, limit) + 1);
  if (cells.length > limit) cells.length = limit;
  const moving = cells[fromI];
  if (!moving) return cards;
  cells[fromI] = null;

  if (fromI < toI) {
    for (let i = fromI; i < toI; i++) cells[i] = cells[i + 1] ?? null;
    cells[toI] = moving;
  } else {
    let empty = -1;
    for (let i = toI; i < Math.min(cells.length, limit); i++) {
      if (cells[i] == null) { empty = i; break; }
    }
    if (empty < 0) {
      if (cells.length < limit) {
        empty = cells.length;
        cells.push(null);
      } else {
        return cards;
      }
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

function laterSlotWins(a: Card, b: Card): number {
  const ta = a.slotUpdatedAt ?? '';
  const tb = b.slotUpdatedAt ?? '';
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * After a sync merge, make sure no two cards share a page/slot. The later
 * slotUpdatedAt keeps the pocket (ties break on id). The other card shifts to
 * the next empty pocket, staying inside the set's page range when it has one.
 * Does not stamp a new slotUpdatedAt, so a repair does not fight the next sync.
 * Unpinned cards are left alone.
 */
export function normalizeBinderSlots(cards: Card[], pagesSpec?: string | null): Card[] {
  const byIndex = new Map<number, Card[]>();
  for (const c of cards) {
    if (!isValidSlot(c.page, c.slot)) continue;
    const i = slotIndex({ page: c.page!, slot: c.slot! });
    const list = byIndex.get(i);
    if (list) list.push(c);
    else byIndex.set(i, [c]);
  }
  if (![...byIndex.values()].some((list) => list.length > 1)) return cards;

  const range = parsePageRange(pagesSpec);
  const startI = slotIndex({ page: range?.start ?? 1, slot: 1 });
  const endI = range ? slotIndex({ page: range.end, slot: SLOTS_PER_PAGE }) : Math.max(startI, ...byIndex.keys(), 0);
  const cells: (Card | null)[] = Array(endI + 1).fill(null);
  const displaced: Card[] = [];
  for (const [i, list] of [...byIndex.entries()].sort((a, b) => a[0] - b[0])) {
    while (cells.length <= i) cells.push(null);
    if (list.length === 1) {
      if (!cells[i]) cells[i] = list[0];
      else displaced.push(list[0]);
      continue;
    }
    const ranked = [...list].sort(laterSlotWins);
    const winner = ranked[ranked.length - 1];
    if (!cells[i]) cells[i] = winner;
    else displaced.push(winner);
    displaced.push(...ranked.slice(0, -1));
  }

  const findEmpty = (after: number): number => {
    const last = range ? endI : Math.max(cells.length - 1, after);
    for (let i = after + 1; i <= last; i++) {
      while (cells.length <= i) cells.push(null);
      if (!cells[i]) return i;
    }
    for (let i = startI; i <= last; i++) {
      while (cells.length <= i) cells.push(null);
      if (!cells[i]) return i;
    }
    if (!range) {
      cells.push(null);
      return cells.length - 1;
    }
    return -1;
  };

  for (const c of displaced) {
    const from = isValidSlot(c.page, c.slot) ? slotIndex({ page: c.page!, slot: c.slot! }) : startI - 1;
    const i = findEmpty(from);
    if (i < 0) continue;
    cells[i] = c;
  }

  const placed = new Map<string, SlotPos>();
  cells.forEach((c, i) => { if (c) placed.set(c.id, posFromIndex(i)); });
  let changed = false;
  const next = cards.map((c) => {
    const pos = placed.get(c.id);
    if (!pos) return c;
    if (c.page === pos.page && c.slot === pos.slot) return c;
    changed = true;
    return { ...c, page: pos.page, slot: pos.slot };
  });
  return changed ? next : cards;
}

/**
 * Give cards with no saved slot a stable pocket inside the set's page range
 * (first empty pockets, in list order). Stamps slotUpdatedAt once. Already
 * pinned cards are left alone, and a second call returns the same array.
 */
export function assignStableSlots(cards: Card[], pagesSpec?: string | null, at?: string): Card[] {
  const loose = cards.filter((c) => !isValidSlot(c.page, c.slot));
  if (!loose.length) return cards;
  const range = parsePageRange(pagesSpec);
  const start = range?.start ?? 1;
  let end = range?.end ?? start;
  const cells: (Card | null)[] = [];
  for (const c of cards) {
    if (!isValidSlot(c.page, c.slot)) continue;
    const i = slotIndex({ page: c.page!, slot: c.slot! });
    while (cells.length <= i) cells.push(null);
    if (!cells[i]) cells[i] = c;
    if (!range && c.page! > end) end = c.page!;
  }
  const startI = slotIndex({ page: start, slot: 1 });
  const endI = slotIndex({ page: end, slot: SLOTS_PER_PAGE });
  while (cells.length <= endI) cells.push(null);
  const assigned = new Map<string, SlotPos>();
  let cursor = startI;
  const nextEmpty = (): number => {
    for (let i = cursor; i <= endI; i++) {
      if (!cells[i]) { cursor = i + 1; return i; }
    }
    if (!range) {
      const i = cells.length;
      cells.push(null);
      cursor = i + 1;
      return i;
    }
    return -1;
  };
  for (const c of loose) {
    const i = nextEmpty();
    if (i < 0) break;
    cells[i] = c;
    assigned.set(c.id, posFromIndex(i));
  }
  if (!assigned.size) return cards;
  const stamp = at ?? new Date().toISOString();
  return cards.map((c) => {
    const pos = assigned.get(c.id);
    if (!pos) return c;
    return { ...c, page: pos.page, slot: pos.slot, slotUpdatedAt: stamp };
  });
}
