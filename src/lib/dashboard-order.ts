import type { Collection, Trunk } from './types';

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
  return Math.max(c.cards.length, c.kind === 'set' && c.officialCount ? c.officialCount : 0);
}

export type SetSort = 'default' | 'value' | 'cost' | 'pct' | 'name';
const SORT_KEY = 'cardvault-set-sort';
export function readSetSort(): SetSort { try { return (localStorage.getItem(SORT_KEY) as SetSort) || 'default'; } catch { return 'default'; } }
export function writeSetSort(s: SetSort) { try { localStorage.setItem(SORT_KEY, s); } catch { /* ignore */ } }
