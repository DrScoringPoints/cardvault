import type { BrowsePrefs, BrowseSort, Collection, Trunk } from './types';
import { setListIsBuilt } from './stats';

export const DASHBOARD_FILTER_KEY = 'cardvault-dashboard-filter';

export function readDashboardFilter(): string {
  try { return sessionStorage.getItem(DASHBOARD_FILTER_KEY) ?? ''; } catch { return ''; }
}

export function writeDashboardFilter(q: string): void {
  try { sessionStorage.setItem(DASHBOARD_FILTER_KEY, q); } catch { /* private mode */ }
}

export function collectionMatchesFilter(col: Collection, filter: string): boolean {
  const q = filter.trim().toLowerCase();
  if (!q) return true;
  return col.name.toLowerCase().includes(q) || (col.setCode ?? '').toLowerCase().includes(q);
}

export interface CollectionGroup {
  title: string;
  note?: string;
  cols: Collection[];
  action?: 'check';
}

/** Same grouping and sort the dashboard uses for tiles. */
export function orderedCollectionGroups(collections: Collection[], trunks: Trunk[], filter = ''): CollectionGroup[] {
  const match = (c: Collection) => collectionMatchesFilter(c, filter);
  const shownInTrunk = new Set<string>();
  const groups: CollectionGroup[] = [];
  for (const t of trunks) {
    const cols = collections.filter((c) => c.trunk === t.name && match(c));
    cols.forEach((c) => shownInTrunk.add(c.id));
    if (cols.length) groups.push({ title: t.name, note: t.description, cols });
  }
  const customs = collections.filter((c) => c.kind === 'custom' && match(c));
  const binders = collections.filter((c) => c.kind === 'binder' && match(c));
  const main = collections.filter((c) => c.series === 'main' && !shownInTrunk.has(c.id) && match(c))
    .sort((a, b) => (b.tcgDate || '').localeCompare(a.tcgDate || '') || a.name.localeCompare(b.name));
  const side = collections.filter((c) => c.series === 'side' && !shownInTrunk.has(c.id) && match(c))
    .sort((a, b) => (b.tcgDate || '').localeCompare(a.tcgDate || '') || a.name.localeCompare(b.name));
  const loose = collections.filter((c) => c.kind === 'set' && !c.series && !shownInTrunk.has(c.id) && match(c));
  if (customs.length) groups.push({ title: 'Custom collections', cols: customs });
  if (binders.length) groups.push({ title: 'Binders', cols: binders });
  if (main.length) groups.push({ title: 'Main Boosters', note: 'Core booster sets. Ones already in a trunk are listed there. Open a set to load its card list (cached after the first time).', cols: main, action: 'check' });
  if (side.length) groups.push({ title: 'Side Boosters', note: 'Side booster sets outside the quarterly core line. Sets already in a trunk are listed there.', cols: side, action: 'check' });
  if (loose.length) groups.push({ title: 'Sets', cols: loose });
  return groups;
}

export function orderedCollections(collections: Collection[], trunks: Trunk[], filter = ''): Collection[] {
  return orderedCollectionGroups(collections, trunks, filter).flatMap((g) => g.cols);
}

export function neighborCollections(
  collections: Collection[],
  trunks: Trunk[],
  id: string,
  filter = '',
): { prev?: Collection; next?: Collection; index: number; total: number } {
  let list = orderedCollections(collections, trunks, filter);
  if (!list.some((c) => c.id === id)) list = orderedCollections(collections, trunks, '');
  const index = list.findIndex((c) => c.id === id);
  if (index < 0) return { index: -1, total: list.length };
  return { prev: list[index - 1], next: list[index + 1], index, total: list.length };
}

/* 1.0.3: header scope + set sort */
export type Scope = 'all' | 'started';
const SCOPE_KEY = 'cardvault-scope';
export function readScope(): Scope { try { return localStorage.getItem(SCOPE_KEY) === 'started' ? 'started' : 'all'; } catch { return 'all'; } }
export function writeScope(s: Scope) { try { localStorage.setItem(SCOPE_KEY, s); } catch { /* ignore */ } }

/** Started = at least one owned card. */
export const isStarted = (c: Collection) => c.cards.some((x) => x.owned);
export const inScope = (cols: Collection[], scope: Scope) => (scope === 'started' ? cols.filter(isStarted) : cols);

/** Card count for header totals: the set's official size when its list isn't fully loaded yet. */
export function scopeCardCount(c: Collection): number {
  return Math.max(c.cards.length, c.kind === 'set' && c.officialCount && !setListIsBuilt(c) ? c.officialCount : 0);
}

export type SetSort = 'default' | 'value' | 'cost' | 'pct' | 'name';
const SORT_KEY = 'cardvault-set-sort';
export function readSetSort(): SetSort { try { return (localStorage.getItem(SORT_KEY) as SetSort) || 'default'; } catch { return 'default'; } }
export function writeSetSort(s: SetSort) { try { localStorage.setItem(SORT_KEY, s); } catch { /* ignore */ } }


export const COL_GROUPS = [
  { id: 'core', label: 'Core Boosters' },
  { id: 'side', label: 'Side Sets' },
  { id: 'structure', label: 'Structure Decks' },
  { id: 'tin', label: 'Tins' },
  { id: 'promo', label: 'Promos' },
  { id: 'binder', label: 'My Binders' },
  { id: 'other', label: 'Other' },
] as const;
export type ColGroupId = (typeof COL_GROUPS)[number]['id'];

/** Type for the Collections chips. Catalog series first; name heuristics for tins/promos/decks; unknown → Other. */
export function collectionGroupId(c: Collection): ColGroupId {
  if (c.kind === 'binder') return 'binder';
  if (c.series === 'main') return 'core';
  if (c.series === 'side') return 'side';
  const n = c.name;
  if (/structure deck|starter deck|starter set|chronicles deck|demo deck/i.test(n)) return 'structure';
  if (/\btins?\b|mega[ -]?tin|collector'?s tin/i.test(n)) return 'tin';
  if (/promotional|\bpromos?\b|lost art|prize card|hobby league|world championship|kc grand|ots tournament|\bchampionship\b/i.test(n)) return 'promo';
  return 'other';
}

export const ERAS = [
  { id: 'dm', label: 'DM', from: '2002-01-01', to: '2005-07-31' },
  { id: 'gx', label: 'GX', from: '2005-08-01', to: '2008-08-11' },
  { id: '5ds', label: "5D's", from: '2008-08-12', to: '2011-08-15' },
  { id: 'zexal', label: 'ZEXAL', from: '2011-08-16', to: '2014-08-14' },
  { id: 'arcv', label: 'ARC-V', from: '2014-08-15', to: '2017-08-03' },
  { id: 'vrains', label: 'VRAINS', from: '2017-08-04', to: '2020-08-06' },
  { id: 'modern', label: 'Modern', from: '2020-08-07', to: '9999-12-31' },
] as const;
export type EraId = (typeof ERAS)[number]['id'];

export function collectionEra(c: Collection): EraId | null {
  const d = c.tcgDate;
  if (!d) return null;
  const day = d.slice(0, 10);
  return ERAS.find((e) => day >= e.from && day <= e.to)?.id ?? null;
}

export const PROGRESS_FILTERS = [
  { id: 'none', label: 'Not started' },
  { id: 'in', label: 'In progress' },
  { id: 'ninety', label: '90%+' },
  { id: 'done', label: 'Complete' },
] as const;
export type ProgressId = (typeof PROGRESS_FILTERS)[number]['id'];

export function progressBucket(c: Collection): ProgressId {
  const total = scopeCardCount(c) || c.cards.length;
  const owned = c.cards.filter((x) => x.owned).length;
  if (owned <= 0) return 'none';
  if (total <= 0) return 'done';
  const pct = (owned / total) * 100;
  if (pct >= 100) return 'done';
  if (pct >= 90) return 'ninety';
  return 'in';
}

export const BROWSE_SORTS: { id: BrowseSort; label: string }[] = [
  { id: 'newest', label: 'Newest release' },
  { id: 'oldest', label: 'Oldest release' },
  { id: 'az', label: 'A–Z' },
  { id: 'most', label: 'Most complete' },
  { id: 'least', label: 'Least complete' },
  { id: 'value', label: 'Highest value' },
  { id: 'opened', label: 'Recently opened' },
];

export function pctOf(c: Collection): number {
  const total = scopeCardCount(c) || c.cards.length;
  const owned = c.cards.filter((x) => x.owned).length;
  return total ? owned / total : 0;
}

export function ownedValueOf(c: Collection): number {
  return c.cards.reduce((n, x) => n + (x.owned && x.price != null ? x.price * (x.qty ?? 1) : 0), 0);
}

export function sortCollections(cols: Collection[], sort: BrowseSort, recents: { id: string; at: string }[] = []): Collection[] {
  const openedAt = new Map(recents.map((r) => [r.id, r.at]));
  const list = [...cols];
  const byName = (a: Collection, b: Collection) => a.name.localeCompare(b.name);
  list.sort((a, b) => {
    if (sort === 'newest') return (b.tcgDate || '').localeCompare(a.tcgDate || '') || byName(a, b);
    if (sort === 'oldest') return (a.tcgDate || '9999').localeCompare(b.tcgDate || '9999') || byName(a, b);
    if (sort === 'az') return byName(a, b);
    if (sort === 'most') return pctOf(b) - pctOf(a) || byName(a, b);
    if (sort === 'least') return pctOf(a) - pctOf(b) || byName(a, b);
    if (sort === 'value') return ownedValueOf(b) - ownedValueOf(a) || byName(a, b);
    if (sort === 'opened') return (openedAt.get(b.id) || '').localeCompare(openedAt.get(a.id) || '') || byName(a, b);
    return byName(a, b);
  });
  return list;
}

export function pinThenSort(cols: Collection[], pins: string[], sort: BrowseSort, recents: { id: string; at: string }[] = []): Collection[] {
  const byId = new Map(cols.map((c) => [c.id, c]));
  const pinned = pins.map((id) => byId.get(id)).filter((c): c is Collection => !!c);
  const pinSet = new Set(pinned.map((c) => c.id));
  return [...pinned, ...sortCollections(cols.filter((c) => !pinSet.has(c.id)), sort, recents)];
}

export function filterBrowse(
  cols: Collection[],
  opts: { group?: ColGroupId | ''; era?: EraId | ''; progress?: ProgressId | ''; q?: string },
): Collection[] {
  return cols.filter((c) => {
    if (opts.group && collectionGroupId(c) !== opts.group) return false;
    if (opts.era && collectionEra(c) !== opts.era) return false;
    if (opts.progress && progressBucket(c) !== opts.progress) return false;
    if (opts.q && !collectionMatchesFilter(c, opts.q)) return false;
    return true;
  });
}

export function pushRecent(recents: { id: string; at: string }[] | undefined, id: string, at: string): { id: string; at: string }[] {
  return [{ id, at }, ...(recents ?? []).filter((r) => r.id !== id)].slice(0, 5);
}

export function togglePinList(pins: string[] | undefined, id: string): string[] {
  const cur = pins ?? [];
  return cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
}

export function mergeBrowse(local?: BrowsePrefs, remote?: BrowsePrefs, localNewer = true): BrowsePrefs | undefined {
  if (!local && !remote) return undefined;
  const a = local ?? {}, b = remote ?? {};
  const recents = [...(a.recents ?? []), ...(b.recents ?? [])]
    .sort((x, y) => y.at.localeCompare(x.at))
    .filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i)
    .slice(0, 5);
  const newer = localNewer ? a : b;
  const older = localNewer ? b : a;
  const pins = [...(newer.pins ?? [])];
  for (const id of older.pins ?? []) if (!pins.includes(id)) pins.push(id);
  return {
    sort: newer.sort ?? older.sort,
    view: newer.view ?? older.view,
    pins,
    recents,
  };
}

export const DASH_SCROLL_KEY = 'cardvault-dash-scroll';

/**
 * Remembered Collections scroll. The position is saved while the page is still on screen and frozen the moment the
 * user leaves (hash change or tile click), so the next page shrinking the document, or the router's scroll-to-top,
 * can't overwrite it with a clamped value.
 */
export function createScrollMemory(storage: Pick<Storage, 'getItem' | 'setItem'>, key = DASH_SCROLL_KEY) {
  let left = false;
  const write = (y: number) => { try { storage.setItem(key, String(Math.max(0, Math.round(y)))); } catch { /* ignore */ } };
  return {
    /** Call from scroll events. Ignored once the user has left. */
    track(y: number) { if (!left) write(y); },
    /** Call before navigating away (click or hashchange) with the position still on screen. Later calls are ignored. */
    leave(y: number) { if (left) return; write(y); left = true; },
    read(): number { try { const n = Number(storage.getItem(key) || 0); return n > 0 ? n : 0; } catch { return 0; } },
  };
}
