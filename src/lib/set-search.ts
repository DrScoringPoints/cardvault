import type { Collection } from './types';
import { baseSetCode, familyForCollection, parseSetNumber } from './reprint-editions';
import { foldName } from './name-search';

export interface SetHit {
  id: string;
  name: string;
  /** The code that matched (official tile code, alias, or a contained source code like LART). */
  setCode: string;
  /** How this collection matched the typed code. `contained` means the code was folded into this collection. */
  via: 'official' | 'alias' | 'contained' | 'name';
}

/** A set-code or card-number token: BETB, lob, psv, LART, BETB-EN001, betb-en0. */
export function looksLikeSetCode(token: string): boolean {
  return /^[a-z0-9]{2,6}(?:-[a-z0-9]*)?$/i.test(token.trim());
}

/** Full or partial card number (has a hyphen): BETB-EN001, betb-en0, PSV-000. */
export function looksLikeCardNumber(token: string): boolean {
  return /^[a-z0-9]{2,6}-[a-z0-9]*$/i.test(token.trim()) && token.includes('-');
}

/** Just a set abbreviation, no number suffix: BETB, LART, psv. */
export function isBareSetCodeQuery(q: string): boolean {
  return /^[a-z0-9]{3,6}$/i.test(q.trim());
}

/** Name search on the Search page: run for any non-card-number query, including short names like Jinzo. */
export function shouldSearchCardNames(term: string): boolean {
  const q = term.trim();
  return q.length >= 2 && !looksLikeCardNumber(q);
}

/** Enter opens a set only on an exact code (BETB, LART, MRL). Prefixes like pot/red/BET stay in the dropdown. */
export function exactSetMatch(query: string, collections: Collection[]): SetHit | undefined {
  const term = query.trim();
  if (!isBareSetCodeQuery(term)) return undefined;
  const want = term.toUpperCase();
  return matchSets(term, collections).find((h) => h.setCode.toUpperCase() === want);
}

/** Letters before the hyphen, uppercased: BETB-EN001 → BETB, LART → LART. */
export function codePrefix(number: string): string {
  const t = number.toUpperCase().replace(/\s/g, '');
  return (parseSetNumber(t)?.code ?? t.split('-')[0] ?? t);
}

function codeTokens(query: string): string[] {
  return query.trim().split(/\s+/).filter((t) => looksLikeSetCode(t) && codePrefix(t).length >= 3);
}

/** Official catalog / reprint-family codes this collection is listed under. */
export function officialCodesOf(col: Collection): string[] {
  const codes = new Set<string>();
  if (col.setCode) {
    const p = parseSetNumber(col.setCode)?.code ?? baseSetCode(col.setCode);
    if (p) codes.add(p.toUpperCase());
    codes.add(col.setCode.toUpperCase().split('-')[0]);
  }
  const family = familyForCollection(col);
  if (family) {
    codes.add(family.tileCode.toUpperCase());
    for (const a of family.aliasCodes) codes.add(a.toUpperCase());
    for (const pr of family.printings) codes.add(pr.code.toUpperCase());
  }
  return [...codes].filter(Boolean);
}

/** Unique set-code prefixes actually present on cards (and printings) in this collection. */
export function containedCodesOf(col: Collection): string[] {
  const codes = new Set<string>();
  for (const c of col.cards) {
    if (c.number) codes.add(codePrefix(c.number));
    for (const p of c.printings ?? []) if (p.number) codes.add(codePrefix(p.number));
  }
  codes.delete('');
  return [...codes];
}

function prefixHits(codes: string[], token: string): { code: string; exact: boolean }[] {
  const t = codePrefix(token);
  if (t.length < 3) return [];
  const out: { code: string; exact: boolean }[] = [];
  for (const c of codes) {
    if (c === t) out.push({ code: c, exact: true });
    else if (c.startsWith(t)) out.push({ code: c, exact: false });
  }
  return out;
}

function concentration(col: Collection, code: string): { count: number; share: number } {
  const cards = col.cards;
  if (!cards.length) return { count: 0, share: 0 };
  const count = cards.filter((c) => codePrefix(c.number) === code || (c.printings ?? []).some((p) => codePrefix(p.number) === code)).length;
  return { count, share: count / cards.length };
}

/**
 * Match collections for a typed set code or card number.
 * Official and alias tiles first (BETB, PSV, MRL → Spell Ruler), then collections that
 * contain that source code because it was folded in (LART in a promo collection).
 * Catch-all binders lose to a collection where the code is concentrated.
 */
export function matchSets(query: string, collections: Collection[]): SetHit[] {
  const tokens = codeTokens(query);
  if (!tokens.length) return [];
  const hits = new Map<string, SetHit & { rank: number }>();
  const add = (col: Collection, setCode: string, via: SetHit['via'], rank: number) => {
    const prev = hits.get(col.id);
    if (prev && prev.rank <= rank) return;
    hits.set(col.id, { id: col.id, name: col.name, setCode, via, rank });
  };

  for (const token of tokens) {
    for (const col of collections) {
      const official = officialCodesOf(col);
      const found = prefixHits(official, token);
      const exact = found.find((f) => f.exact);
      if (exact) {
        const tile = (col.setCode ?? '').toUpperCase().split('-')[0];
        add(col, exact.code, exact.code === tile ? 'official' : 'alias', 0);
        continue;
      }
      if (found.length) {
        const best = found.sort((a, b) => a.code.length - b.code.length)[0];
        add(col, best.code, 'official', 1 + best.code.length / 100);
      }
    }
  }

  // Contained (folded) codes: only used when this code is not already an official tile somewhere.
  const officialAll = new Set(collections.flatMap(officialCodesOf));
  for (const token of tokens) {
    const t = codePrefix(token);
    type Cand = { col: Collection; code: string; exact: boolean; count: number; share: number };
    const cands: Cand[] = [];
    for (const col of collections) {
      for (const hit of prefixHits(containedCodesOf(col), token)) {
        if (officialAll.has(hit.code)) continue;
        const { count, share } = concentration(col, hit.code);
        if (count === 0) continue;
        cands.push({ col, code: hit.code, exact: hit.exact, count, share });
      }
    }
    // One home collection per code: most copies, then highest share (a dedicated promo set beats A-Z).
    const byCode = new Map<string, Cand[]>();
    for (const c of cands) {
      const list = byCode.get(c.code) ?? [];
      list.push(c);
      byCode.set(c.code, list);
    }
    for (const [code, list] of byCode) {
      list.sort((a, b) => b.count - a.count || b.share - a.share || a.col.name.localeCompare(b.col.name));
      const home = list[0];
      add(home.col, code, 'contained', home.exact && code === t ? 10 : 11);
    }
  }

  return [...hits.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).map(({ rank: _r, ...h }) => h);
}

export function setPath(hit: SetHit): string {
  return hit.via === 'contained' ? `/c/${hit.id}?q=${encodeURIComponent(hit.setCode)}` : `/c/${hit.id}`;
}

/** Source codes folded into a collection that is not itself that set's official tile. For the release report and tests. */
export function consolidatedCodeMap(collections: Collection[]): { id: string; name: string; codes: string[] }[] {
  const officialAll = new Set(collections.flatMap(officialCodesOf));
  const homes = new Map<string, { id: string; name: string; codes: string[] }>();
  const allCodes = new Set(collections.flatMap(containedCodesOf));
  for (const code of allCodes) {
    if (officialAll.has(code)) continue;
    const hits = matchSets(code, collections).filter((h) => h.via === 'contained' && h.setCode === code);
    const home = hits[0];
    if (!home) continue;
    const rec = homes.get(home.id) ?? { id: home.id, name: home.name, codes: [] };
    rec.codes.push(code);
    homes.set(home.id, rec);
  }
  return [...homes.values()].map((r) => ({ ...r, codes: r.codes.sort() })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Words of a collection name, folded: "Battles of Legend: Hero's Revenge" → [battles, of, legend, hero, s, revenge]. */
function nameWords(name: string): string[] {
  return name.split(/[^\p{L}\p{N}]+/u).map(foldName).filter(Boolean);
}

/**
 * Match collections by a word (or the start of a word) in their name: "maestros" or "maest" → Magnificent Maestros.
 * Every typed word must start some word of the name (case, hyphens and punctuation ignored).
 * Rank: the full name typed exactly, then every typed word is a whole word of the name, then word-start matches.
 */
export function matchCollectionNames(query: string, collections: Collection[]): SetHit[] {
  const tokens = nameWords(query);
  if (!tokens.length || foldName(query).length < 3) return [];
  const typed = foldName(query);
  const hits: { hit: SetHit; rank: number }[] = [];
  for (const col of collections) {
    const words = nameWords(col.name);
    if (!tokens.every((t) => words.some((w) => w.startsWith(t)))) continue;
    const whole = tokens.every((t) => words.includes(t));
    const rank = foldName(col.name) === typed ? 0 : whole ? 1 : 2;
    hits.push({ hit: { id: col.id, name: col.name, setCode: (col.setCode ?? '').toUpperCase().split('-')[0], via: 'name' }, rank });
  }
  return hits.sort((a, b) => a.rank - b.rank || a.hit.name.localeCompare(b.hit.name)).map((h) => h.hit);
}

/** Search-bar suggestions: set-code matches first (unchanged), then collections matched by a word of their name. */
export function searchCollections(query: string, collections: Collection[]): SetHit[] {
  const codeHits = matchSets(query, collections);
  const seen = new Set(codeHits.map((h) => h.id));
  return [...codeHits, ...matchCollectionNames(query, collections).filter((h) => !seen.has(h.id))];
}

/**
 * Enter in the search bar opens a collection only when the target is unambiguous:
 * an exact set code (BETB), or exactly one suggestion that is the typed full name or contains every typed word
 * as a whole word ("maestros"). A word start like "maest", or several matches, stays in the dropdown to pick from.
 */
export function enterCollectionMatch(query: string, collections: Collection[]): SetHit | undefined {
  const exact = exactSetMatch(query, collections);
  if (exact) return exact;
  const hits = searchCollections(query, collections);
  if (hits.length !== 1) return undefined;
  const only = hits[0];
  if (only.via !== 'name') return undefined;
  const words = nameWords(only.name);
  const tokens = nameWords(query);
  return tokens.length && tokens.every((t) => words.includes(t)) ? only : undefined;
}
