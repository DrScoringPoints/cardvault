import type { Collection } from './types';
import { scanPath as scanPathForSearch } from './set-code-scan';
import { foldName } from './name-search';

export const SEARCH_POPUP_MIN = 10;
export const SEARCH_POPUP_MAX = 15;

export interface SearchCardHit {
  name: string;
  /** Lowest known stored price across his collections, when any row has one. */
  price: number | null;
  owned: boolean;
}

/** "Blue-Eyes Toon Dragon (extended art)" is the same card as "Blue-Eyes Toon Dragon". */
export const baseCardName = (name: string) => name.replace(/\s*\((?:extended art|alternate art|alt art)\)\s*$/i, '').trim();

const words = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Lower is better. null = does not match. */
export function cardRelevance(name: string, query: string): number | null {
  const q = foldName(query);
  if (!q) return null;
  const n = foldName(name);
  const nameWords = words(name);
  const qWords = words(query);
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  if (qWords.length && qWords.every((w) => nameWords.some((nw) => nw.startsWith(w)))) return 2;
  if (n.includes(q)) return 3;
  if (qWords.length > 1 && qWords.every((w) => n.includes(w))) return 4;
  return null;
}

/**
 * The popup opens ONLY on a Search submit (button / Enter) with a non-empty query, never while typing.
 */
export function shouldOpenSearchPopup(trigger: 'typing' | 'submit', query: string): boolean {
  return trigger === 'submit' && query.trim().length > 0;
}

/** Card page for a picked suggestion: viewing only, never adds the card to a set. */
export const searchCardPath = (name: string) => '/card/' + encodeURIComponent(name);

/**
 * Rank unique card names for the Search popup. Each distinct card name appears once
 * (case/punctuation-insensitive), even when it is printed in many sets.
 */
export function rankSearchCards(
  query: string,
  catalogNames: readonly string[],
  collections: readonly Collection[] = [],
  limit = SEARCH_POPUP_MAX,
): SearchCardHit[] {
  const local = new Map<string, { price: number | null; owned: boolean }>();
  for (const col of collections) {
    for (const c of col.cards) {
      const k = foldName(c.name);
      if (!k) continue;
      const cur = local.get(k) ?? { price: null, owned: false };
      if (c.owned) cur.owned = true;
      if (typeof c.price === 'number' && Number.isFinite(c.price) && (cur.price == null || c.price < cur.price)) cur.price = c.price;
      local.set(k, cur);
    }
  }
  const seen = new Set<string>();
  const rows: Array<SearchCardHit & { rank: number; inVault: boolean }> = [];
  const consider = (raw: string) => {
    const name = baseCardName(raw);
    const k = foldName(name);
    if (!k || seen.has(k)) return;
    const rank = cardRelevance(name, query);
    if (rank == null) return;
    seen.add(k);
    const l = local.get(k);
    rows.push({ name, price: l?.price ?? null, owned: !!l?.owned, rank, inVault: !!l });
  };
  for (const col of collections) for (const c of col.cards) consider(c.name);
  for (const n of catalogNames) consider(n);
  // A base card whose name begins other matches ("Blue-Eyes White Dragon" -> "... the White Phantom Beast") is the likely pick.
  const folded = rows.map((r) => foldName(r.name));
  const family = (i: number) => folded.filter((f, j) => j !== i && f.length > folded[i].length && f.startsWith(folded[i])).length;
  const fam = new Map(rows.map((r, i) => [r, family(i)]));
  rows.sort((a, b) =>
    a.rank - b.rank
    || (fam.get(b) ?? 0) - (fam.get(a) ?? 0)
    || Number(b.owned) - Number(a.owned)
    || Number(b.inVault) - Number(a.inVault)
    || a.name.length - b.name.length
    || a.name.localeCompare(b.name));
  return rows.slice(0, Math.max(1, Math.min(limit, SEARCH_POPUP_MAX))).map(({ name, price, owned }) => ({ name, price, owned }));
}

/** Merge online fname results into the ranked list, still unique by card name and capped at 15. */
export function mergeOnlineCards(base: SearchCardHit[], onlineNames: readonly string[], query: string, limit = SEARCH_POPUP_MAX): SearchCardHit[] {
  const seen = new Set(base.map((h) => foldName(h.name)));
  const extra: SearchCardHit[] = [];
  for (let name of onlineNames) {
    name = baseCardName(name);
    const k = foldName(name);
    if (!k || seen.has(k) || cardRelevance(name, query) == null) continue;
    seen.add(k);
    extra.push({ name, price: null, owned: false });
  }
  return [...base, ...extra].slice(0, limit);
}

/**
 * vc52 (Beat nit): a query that is a card set code, e.g. "LOB-001", "lob 001", "MAMS-EN007".
 * Returns the tidied code, or '' when the query is a name / set name instead.
 */
export function searchSetCodeQuery(query: string): string {
  const t = (query ?? '').toUpperCase().replace(/[\u2010-\u2015\u2212_.~]/g, '-').trim().replace(/\s*-\s*/g, '-').replace(/\s+/g, '-');
  if (/^[A-Z0-9]{2,5}-[A-Z]{0,2}[0-9]{3}$/.test(t) && /[A-Z]/.test(t.split('-')[0])) return t;
  const m = /^([A-Z0-9]{2,5})([A-Z]{2})([0-9]{3})$/.exec(t);
  if (m && /[A-Z]/.test(m[1]) && !/^\d+$/.test(m[1])) return `${m[1]}-${m[2]}${m[3]}`;
  return '';
}

/** Card page for an exact printing found by set code: viewing only, never adds it to a set. */
export const searchSetCodePath = (name: string, code: string) => scanPathForSearch(name, code);
