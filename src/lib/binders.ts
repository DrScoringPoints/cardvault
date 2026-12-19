import { scopeCardCount } from './dashboard-order';
import { isAzBinder, SPECIAL_BINDER_ID } from './binder-dedupe';
import type { AppData, Collection, Trunk } from './types';

export function trimBinder(s: string | undefined | null): string {
  return (s ?? '').trim();
}

/** Unique binder names, trunks list first, then any name still sitting on a set. */
export function binderNames(trunks: Trunk[], collections: Collection[]): string[] {
  const names: string[] = [];
  const add = (raw: string | undefined) => {
    const n = trimBinder(raw);
    if (!n || names.some((x) => x.toLowerCase() === n.toLowerCase())) return;
    names.push(n);
  };
  for (const t of trunks) add(t.name);
  for (const c of collections) add(c.trunk);
  return names;
}

/** Reuse an existing binder's spelling when the typed name matches it case-insensitively. */
export function canonicalBinderName(names: readonly string[], typed: string): string {
  const n = trimBinder(typed);
  return names.find((x) => x.toLowerCase() === n.toLowerCase()) ?? n;
}

function withoutSet(trunks: Trunk[], col: Collection): Trunk[] {
  const key = col.name.toLowerCase();
  return trunks.map((t) => ({ ...t, sets: t.sets.filter((s) => s.name.toLowerCase() !== key) }));
}

/**
 * Drop a trunk that no collection still points at. An empty { name, sets: [] } leftover
 * after the last set is cleared is not revived on merge or backup export, unless a
 * collection still has that binder name.
 */
export function pruneEmptyTrunks(trunks: Trunk[], collections: Collection[]): Trunk[] {
  // A binder stays while a set points at it, or while its own set list still names sets that exist. Before 1.0.5.15
  // only the set's own binder field counted, so sets whose field was lost made every binder look empty and sync
  // dropped them (the Dec 19 wipe).
  const names = new Set(collections.map((c) => trimBinder(c.name).toLowerCase()));
  const codes = new Set(collections.map((c) => trimBinder(c.setCode).toLowerCase()).filter(Boolean));
  return trunks.filter((t) =>
    collections.some((c) => trimBinder(c.trunk).toLowerCase() === t.name.toLowerCase()) ||
    (t.sets ?? []).some((s) => names.has(trimBinder(s.name).toLowerCase()) || (s.code && codes.has(trimBinder(s.code).toLowerCase()))),
  );
}

/** Starting page from a range like "1-12", "27–38", or "p13-26". */
export function pageStart(pages?: string | null): number | null {
  const m = (pages ?? '').match(/(\d+)/);
  return m ? Number(m[1]) : null;
}

export function setIsStarted(c: Collection): boolean {
  return c.cards.some((x) => x.owned);
}

function byStartingPage(a: Collection, b: Collection): number {
  const pa = pageStart(a.pages);
  const pb = pageStart(b.pages);
  if (pa != null && pb != null && pa !== pb) return pa - pb;
  if (pa != null && pb == null) return -1;
  if (pb != null && pa == null) return 1;
  return a.name.localeCompare(b.name);
}

/** Sets listed for a binder, by starting page, then name. */
export function orderSetsInBinder(cols: Collection[], _trunk?: Trunk): Collection[] {
  return [...cols].sort(byStartingPage);
}

/** Unstarted official catalog sets stay hidden in "No binder" until Show all. */
export function visibleNoneBinderSets(cols: Collection[], showAll: boolean): Collection[] {
  return showAll ? cols : cols.filter(setIsStarted);
}

function upsertTrunk(trunks: Trunk[], name: string, col: Collection, pages?: string): Trunk[] {
  const list = withoutSet(trunks, col);
  const entry = { name: col.name, code: col.setCode, pages: pages || undefined };
  const idx = list.findIndex((t) => t.name.toLowerCase() === name.toLowerCase());
  if (idx >= 0) {
    return list.map((t, i) => (i === idx ? { ...t, name, sets: [...t.sets, entry] } : t));
  }
  return [...list, { name, sets: [entry] }];
}

const stamp = () => new Date().toISOString();

/**
 * Assign, change, or clear the binder (trunk) and optional pages on one set.
 * Keeps the trunks list in sync so imported binders and in-app ones share the same list.
 */
export function assignBinder(data: AppData, id: string, binder: string | null, pages?: string | null): AppData {
  const col = data.collections.find((c) => c.id === id);
  if (!col) return data;
  const ts = stamp();
  const name = canonicalBinderName(binderNames(data.trunks, data.collections), binder ?? '');
  if (!name) {
    const collections = data.collections.map((c) => (
      c.id === id ? { ...c, trunk: undefined, pages: undefined, updatedAt: ts } : c
    ));
    return { ...data, collections, trunks: pruneEmptyTrunks(withoutSet(data.trunks, col), collections), updatedAt: ts };
  }
  const nextPages = pages === undefined ? trimBinder(col.pages) : trimBinder(pages);
  const collections = data.collections.map((c) => (
    c.id === id ? { ...c, trunk: name, pages: nextPages || undefined, updatedAt: ts } : c
  ));
  const updated = collections.find((c) => c.id === id)!;
  return { ...data, collections, trunks: pruneEmptyTrunks(upsertTrunk(data.trunks, name, updated, nextPages), collections), updatedAt: ts };
}

/** Rename a binder; every set (and the trunks list entry) follows the new name. */
export function renameBinder(data: AppData, from: string, to: string): AppData {
  const src = trimBinder(from);
  const destRaw = trimBinder(to);
  if (!src || !destRaw) return data;
  const dest = canonicalBinderName(
    binderNames(data.trunks, data.collections).filter((n) => n.toLowerCase() !== src.toLowerCase()),
    destRaw,
  );
  if (src.toLowerCase() === dest.toLowerCase() && src === dest) return data;
  const ts = stamp();
  const collections = data.collections.map((c) => (
    trimBinder(c.trunk).toLowerCase() === src.toLowerCase() ? { ...c, trunk: dest, updatedAt: ts } : c
  ));
  const srcIdx = data.trunks.findIndex((t) => t.name.toLowerCase() === src.toLowerCase());
  const destIdx = data.trunks.findIndex((t) => t.name.toLowerCase() === dest.toLowerCase() && t.name.toLowerCase() !== src.toLowerCase());
  let trunks = data.trunks.map((t) => ({ ...t, sets: [...t.sets] }));
  if (srcIdx >= 0 && destIdx >= 0) {
    const merged = [...trunks[destIdx].sets];
    for (const s of trunks[srcIdx].sets) {
      if (!merged.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) merged.push(s);
    }
    trunks[destIdx] = { ...trunks[destIdx], sets: merged };
    trunks = trunks.filter((_, i) => i !== srcIdx);
  } else if (srcIdx >= 0) {
    trunks[srcIdx] = { ...trunks[srcIdx], name: dest };
  } else if (destIdx < 0) {
    const sets = collections
      .filter((c) => trimBinder(c.trunk).toLowerCase() === dest.toLowerCase())
      .map((c) => ({ name: c.name, code: c.setCode, pages: c.pages }));
    if (sets.length) trunks = [...trunks, { name: dest, sets }];
  }
  return { ...data, collections, trunks: pruneEmptyTrunks(trunks, collections), updatedAt: ts };
}

export interface BinderGroup {
  name: string;
  title: string;
  description?: string;
  cols: Collection[];
  none: boolean;
}

/** Sets grouped by binder (the trunk field). Named binders first, then "No binder". */
export function groupSetsByBinder(collections: Collection[], trunks: Trunk[]): BinderGroup[] {
  const sets = collections.filter((c) => c.kind === 'set');
  const groups: BinderGroup[] = [];
  const placed = new Set<string>();
  const take = (want: string) => {
    const key = want.toLowerCase();
    const listed = trunks.find((t) => trimBinder(t.name).toLowerCase() === key);
    // Only trust the binder's own set list when no set points at this binder any more (fields lost),
    // so a set the user unassigned from a binder that still has assigned sets stays unassigned.
    const anyOwn = sets.some((c) => trimBinder(c.trunk).toLowerCase() === key);
    const cols = sets.filter((c) => {
      if (placed.has(c.id)) return false;
      const own = trimBinder(c.trunk).toLowerCase();
      if (own) return own === key;
      if (anyOwn) return false;
      return Boolean(listed?.sets?.some((s) => trimBinder(s.name).toLowerCase() === trimBinder(c.name).toLowerCase()
        || (s.code && c.setCode && trimBinder(s.code).toLowerCase() === trimBinder(c.setCode).toLowerCase())));
    });
    cols.forEach((c) => placed.add(c.id));
    return cols;
  };
  for (const t of trunks) {
    groups.push({ name: t.name, title: t.name, description: t.description, cols: orderSetsInBinder(take(t.name), t), none: false });
  }
  const extras = new Map<string, Collection[]>();
  for (const c of sets) {
    if (placed.has(c.id)) continue;
    const n = trimBinder(c.trunk);
    if (!n) continue;
    const list = extras.get(n) ?? [];
    list.push(c);
    extras.set(n, list);
    placed.add(c.id);
  }
  for (const [name, cols] of extras) groups.push({ name, title: name, cols: orderSetsInBinder(cols), none: false });
  const none = sets.filter((c) => !trimBinder(c.trunk) && !placed.has(c.id));
  if (none.length) groups.push({ name: '', title: 'No binder', cols: none, none: true });
  return groups;
}

export function binderStats(cols: Collection[]): { sets: number; total: number; owned: number; pct: number } {
  const total = cols.reduce((n, c) => n + scopeCardCount(c), 0);
  const owned = cols.reduce((n, c) => n + c.cards.filter((x) => x.owned).length, 0);
  return { sets: cols.length, total, owned, pct: total ? (owned / total) * 100 : 0 };
}

/** True for Personal Binder (any binder collection other than Special Binder A-Z). */
export function isPersonalBinder(col: Collection): boolean {
  return isStandaloneBinder(col) && col.id !== SPECIAL_BINDER_ID && !isAzBinder({ ...col, kind: 'binder' }) && !/special binder/i.test(col.name);
}

/** Standalone binder collections (Personal Binder and Special Binder A-Z), Personal Binder first. */
export function isStandaloneBinder(c: Collection): boolean {
  if (c.kind === 'binder') return true;
  if (c.kind === 'set') return false;
  return c.id === SPECIAL_BINDER_ID || c.id === 'personal-binder' || isAzBinder({ ...c, kind: 'binder' }) || /^personal binder\b/i.test(c.name.trim());
}

export function standaloneBinders(collections: Collection[]): Collection[] {
  return collections
    .filter(isStandaloneBinder)
    .sort((a, b) => {
      const pa = isPersonalBinder(a) ? 0 : 1;
      const pb = isPersonalBinder(b) ? 0 : 1;
      return pa - pb || a.name.localeCompare(b.name);
    });
}
