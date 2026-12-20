import type { Collection } from './types';
import { computeStats, setListIsBuilt } from './stats';

export type VaultSetSort =
  | 'release-desc'
  | 'release-asc'
  | 'name-asc'
  | 'completion-desc'
  | 'code-asc';

export type BinderCardSort =
  | 'number'
  | 'rarity-desc'
  | 'price-desc'
  | 'price-asc'
  | 'name';

export const DEFAULT_VAULT_SET_SORT: VaultSetSort = 'release-desc';
export const DEFAULT_BINDER_SORT: BinderCardSort = 'number';

export const VAULT_SET_SORT_OPTIONS: { id: VaultSetSort; label: string; shortLabel: string }[] = [
  { id: 'release-desc', label: 'Release Date (Newest)', shortLabel: 'Newest' },
  { id: 'release-asc', label: 'Release Date (Oldest)', shortLabel: 'Oldest' },
  { id: 'name-asc', label: 'A–Z (Set Name)', shortLabel: 'A–Z' },
  { id: 'completion-desc', label: 'Most Complete (% Owned)', shortLabel: '% Owned' },
  { id: 'code-asc', label: 'Set Code (A–Z)', shortLabel: 'Code' },
];

export const BINDER_SORT_OPTIONS: { id: BinderCardSort; label: string; shortLabel: string }[] = [
  { id: 'number', label: 'Set Number (Default)', shortLabel: 'Set #' },
  { id: 'rarity-desc', label: 'Rarity (Highest First)', shortLabel: 'Rarity' },
  { id: 'price-desc', label: 'Price (High → Low)', shortLabel: 'Price ↓' },
  { id: 'price-asc', label: 'Price (Low → High)', shortLabel: 'Price ↑' },
  { id: 'name', label: 'Name (A–Z)', shortLabel: 'A–Z' },
];

export const DEFAULT_SET_SORT_KEY = 'cardvault-default-set-sort';
export const DEFAULT_BINDER_SORT_KEY = 'cardvault-default-binder-sort';
export const SORT_PREFS_EVENT = 'cardvault-sort-prefs';

const VALID_SET_SORTS = new Set<string>(VAULT_SET_SORT_OPTIONS.map((o) => o.id));
const VALID_BINDER_SORTS = new Set<string>(BINDER_SORT_OPTIONS.map((o) => o.id));

function readKey(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}

function writeKey(k: string, v: string) {
  try { localStorage.setItem(k, v); } catch { /* quota / private mode */ }
  try { window.dispatchEvent(new Event(SORT_PREFS_EVENT)); } catch { /* non-browser */ }
}

export function getDefaultSetSort(): VaultSetSort {
  const v = readKey(DEFAULT_SET_SORT_KEY);
  return v && VALID_SET_SORTS.has(v) ? (v as VaultSetSort) : DEFAULT_VAULT_SET_SORT;
}

export function setDefaultSetSort(sort: VaultSetSort): void {
  const valid = VALID_SET_SORTS.has(sort) ? sort : DEFAULT_VAULT_SET_SORT;
  writeKey(DEFAULT_SET_SORT_KEY, valid);
}

export function getDefaultBinderSort(): BinderCardSort {
  const v = readKey(DEFAULT_BINDER_SORT_KEY);
  return v && VALID_BINDER_SORTS.has(v) ? (v as BinderCardSort) : DEFAULT_BINDER_SORT;
}

export function setDefaultBinderSort(sort: BinderCardSort): void {
  const valid = VALID_BINDER_SORTS.has(sort) ? sort : DEFAULT_BINDER_SORT;
  writeKey(DEFAULT_BINDER_SORT_KEY, valid);
}

/** Normalized YYYY-MM-DD release date, or '' when missing/invalid. */
export function normalizedReleaseDate(c: Collection): string {
  const d = (c.tcgDate ?? '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

export function setCompletionRatio(c: Collection): number {
  const stats = computeStats(c.cards);
  const total = Math.max(
    stats.total,
    c.kind === 'set' && c.officialCount && !setListIsBuilt(c) ? c.officialCount : 0,
  );
  return total > 0 ? stats.owned / total : 0;
}

function compareReleaseDesc(a: Collection, b: Collection): number {
  const ad = normalizedReleaseDate(a);
  const bd = normalizedReleaseDate(b);
  if (ad && bd && ad !== bd) return bd.localeCompare(ad);
  if (ad && !bd) return -1;
  if (!ad && bd) return 1;
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
    || (a.setCode ?? '').localeCompare(b.setCode ?? '', undefined, { sensitivity: 'base' })
    || a.id.localeCompare(b.id);
}

function compareReleaseAsc(a: Collection, b: Collection): number {
  const ad = normalizedReleaseDate(a);
  const bd = normalizedReleaseDate(b);
  if (ad && bd && ad !== bd) return ad.localeCompare(bd);
  if (ad && !bd) return -1;
  if (!ad && bd) return 1;
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
    || (a.setCode ?? '').localeCompare(b.setCode ?? '', undefined, { sensitivity: 'base' })
    || a.id.localeCompare(b.id);
}

export function sortVaultSets(cols: Collection[], sort: VaultSetSort = DEFAULT_VAULT_SET_SORT): Collection[] {
  const list = [...cols];
  switch (sort) {
    case 'release-desc':
      return list.sort(compareReleaseDesc);
    case 'release-asc':
      return list.sort(compareReleaseAsc);
    case 'name-asc':
      return list.sort(
        (a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
          || compareReleaseDesc(a, b),
      );
    case 'completion-desc':
      return list.sort((a, b) => {
        const diff = setCompletionRatio(b) - setCompletionRatio(a);
        if (Math.abs(diff) > 1e-9) return diff;
        return compareReleaseDesc(a, b);
      });
    case 'code-asc':
      return list.sort((a, b) => {
        const ac = (a.setCode ?? '').trim().toUpperCase();
        const bc = (b.setCode ?? '').trim().toUpperCase();
        if (ac && bc && ac !== bc) return ac.localeCompare(bc, undefined, { numeric: true, sensitivity: 'base' });
        if (ac && !bc) return -1;
        if (!ac && bc) return 1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
      });
  }
}

/**
 * Yu-Gi-Oh! rarity hierarchy (higher number = rarer).
 * QCR > Starlight > Ghost > Collector's / Pharaoh's > Ultimate > Secret > Gold / Platinum > Ultra > Super > Rare > Common.
 */
export function rarityRank(rarity: string | undefined): number {
  const r = (rarity ?? '').trim().toLowerCase();
  if (!r) return 0;
  if (r.includes('quarter century') || r === 'qcr' || r.includes('10000 secret') || r.includes('20th secret')) return 100;
  if (r.includes('starlight')) return 95;
  if (r.includes('ghost')) return 90;
  if (r.includes("collector's") || r.includes('collector’s') || r.includes('collectors') || r.includes("pharaoh's") || r.includes('pharaoh’s')) return 85;
  if (r.includes('ultimate')) return 80;
  if (r.includes('secret')) return 75;
  if (r.includes('platinum') || r.includes('gold')) return 65;
  if (r.includes('ultra')) return 60;
  if (r.includes('super')) return 50;
  if (r.includes('shatterfoil') || r.includes('starfoil') || r.includes('mosaic') || r.includes('parallel') || r.includes('duel terminal')) return 42;
  if (r === 'rare' || r.includes(' rare')) return 40;
  if (r.includes('short print')) return 25;
  if (r.includes('common')) return 20;
  return 10;
}

/** Numeric-aware set number comparison (LOB-001 < LOB-002 < LOB-010 < LOB-100); empty numbers sort last. */
export function compareSetNumber(aNum: string | undefined, bNum: string | undefined): number {
  const a = (aNum ?? '').trim();
  const b = (bNum ?? '').trim();
  if (a && !b) return -1;
  if (!a && b) return 1;
  // vc58: sort by the numeric card number, ignoring the region tag, so PSV-000 < PSV-EN001 < PSV-003
  // (raw text put every 'PSV-0xx' before 'PSV-ENxxx' because '0' < 'E').
  const pa = splitSetNumber(a), pb = splitSetNumber(b);
  if (pa && pb) {
    return sortPrefix(pa.prefix).localeCompare(sortPrefix(pb.prefix), undefined, { sensitivity: 'base' })
      || pa.num - pb.num
      || pa.tail.localeCompare(pb.tail, undefined, { numeric: true, sensitivity: 'base' })
      || a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

// Magic Ruler (MRL) is the same consolidated set as Spell Ruler (SRL).
const sortPrefix = (p: string) => (p === 'MRL' ? 'SRL' : p);

function splitSetNumber(code: string): { prefix: string; num: number; tail: string } | null {
  const m = code.toUpperCase().match(/^([A-Z0-9]+)-([A-Z]{0,3})(\d+)([A-Z]?)$/);
  return m ? { prefix: m[1], num: Number(m[3]), tail: m[4] } : null;
}
