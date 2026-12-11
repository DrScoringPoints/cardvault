import type { Collection } from './types';
import { baseSetCode, familyForCollection, parseSetNumber } from './reprint-editions';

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
  if (!tokens.length) return matchSetsByName(query, collections);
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

  // Collection-name words (1.0.5.9): "maze" or "muertos" suggests Maze of Muertos without knowing its code.
  for (const h of matchSetsByName(query, collections)) {
    if (!hits.has(h.id)) hits.set(h.id, { ...h, rank: 30 });
  }

  return [...hits.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).map(({ rank: _r, ...h }) => h);
}

const foldWord = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Collections whose name has a word starting with every typed word (3+ letters each): "maze mu" finds Maze of
 * Muertos, "blue eyes" finds Legend of Blue Eyes White Dragon. Suggestions only; Enter still opens a set only on an
 * exact code.
 */
export function matchSetsByName(query: string, collections: Collection[], limit = 8): SetHit[] {
  const words = query.trim().split(/\s+/).map(foldWord).filter(Boolean);
  if (!words.length || words.some((w) => w.length < 2) || words.join('').length < 3) return [];
  const out: SetHit[] = [];
  for (const col of collections) {
    const nameWords = col.name.split(/[\s:\-–—/()]+/).map(foldWord).filter(Boolean);
    if (!words.every((w) => nameWords.some((n) => n.startsWith(w)))) continue;
    out.push({ id: col.id, name: col.name, setCode: (col.setCode ?? '').toUpperCase(), via: 'name' });
  }
  return out.sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name)).slice(0, limit);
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
