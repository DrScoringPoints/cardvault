import type { CardInfo, Printing } from './ygo';
import { foldName, foldedContains } from './name-search';
import { getCardsInSet, getCardsets, listCachedCardInfos, searchCards } from './ygo';
import { ygoPrintingId } from './printings';
import { canonicalRarity } from './rarity';
import type { Collection } from './types';

export interface PrintingHit {
  name: string;
  setName: string;
  setCode: string;
  rarity: string;
  price: number | null;
  price1st?: number | null;
  priceLe?: number | null;
  id: string;
  score: number;
}

export interface SearchCard {
  name: string;
  printings: Array<{ setName: string; setCode: string; rarity: string; price: number | null; price1st?: number | null; priceLe?: number | null }>;
}

const RARITY_TOKENS = new Set([
  'common', 'rare', 'short', 'super', 'ultra', 'secret', 'ultimate', 'ghost', 'gold',
  'platinum', 'collector', 'collectors', "collector's", 'starfoil', 'star', 'prismatic',
  'parallel', 'quarter', 'century', 'premium', 'mosaic', 'shatterfoil', 'crushed',
]);

export function tokenizeQuery(q: string): string[] {
  return q.toLowerCase().replace(/['’]/g, '').trim().split(/\s+/).filter((t) => t.length > 0);
}

export function isRarityToken(token: string): boolean {
  return RARITY_TOKENS.has(token.toLowerCase().replace(/rare$/, '').replace(/-$/, '') ) || RARITY_TOKENS.has(token.toLowerCase());
}

/** 2–6 letter set codes, or codes with a number (PSV, LOB, COTD, PSV-000, SRL-EN039). */
export function isSetCodeToken(token: string): boolean {
  return /^[a-z]{2,6}(?:-?[a-z]{0,2}\d*)?$/i.test(token) && /[a-z]/i.test(token) && token.length <= 14;
}

function words(s: string): string[] {
  return s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

function nameMatches(name: string, token: string): boolean {
  return foldedContains(name, token);
}

function setNameMatches(setName: string, token: string): boolean {
  return nameMatches(setName, token);
}

function codeMatches(setCode: string, token: string): boolean {
  const code = setCode.toUpperCase();
  const t = token.toUpperCase().replace(/\s/g, '');
  if (!t || !code) return false;
  if (code === t || code.replace(/-/g, '') === t.replace(/-/g, '')) return true;
  // A partial card number (BETB-EN0) matches only numbers that start with it, not every card in the set.
  if (t.includes('-')) return code.startsWith(t) || code.replace(/-/g, '').startsWith(t.replace(/-/g, ''));
  const prefix = code.split('-')[0];
  if (prefix === t) return true;
  if (t.length >= 3 && code.startsWith(t)) return true;
  return false;
}

function rarityMatches(rarity: string, token: string): boolean {
  const r = rarity.toLowerCase();
  const t = token.toLowerCase();
  if (!t || !r) return false;
  if (t === 'rare') return r === 'rare';
  if (t === 'short') return r.includes('short');
  if (t === 'super') return r.includes('super');
  if (t === 'ultra') return r.includes('ultra');
  if (t === 'secret') return r.includes('secret');
  if (t === 'common') return r === 'common' || r.endsWith(' common');
  if (t === 'star' || t === 'starfoil') return r.includes('starfoil');
  if (t === 'gold') return r.includes('gold');
  if (t === 'ultimate') return r.includes('ultimate');
  if (t === 'ghost') return r.includes('ghost');
  if (t === 'platinum') return r.includes('platinum');
  if (t === 'collector' || t === 'collectors' || t === "collector's") return r.includes('collector');
  if (t === 'prismatic') return r.includes('prismatic');
  if (t === 'parallel') return r.includes('parallel');
  if (t === 'quarter' || t === 'century') return r.includes('quarter');
  if (t.length >= 3) return r.includes(t);
  return r === t;
}

function tokenMatches(token: string, name: string, setName: string, setCode: string, rarity: string): boolean {
  if (isRarityToken(token) && rarityMatches(rarity, token)) return true;
  if (isSetCodeToken(token) && (codeMatches(setCode, token) || setNameMatches(setName, token))) return true;
  if (nameMatches(name, token)) return true;
  if (setNameMatches(setName, token)) return true;
  if (codeMatches(setCode, token)) return true;
  if (rarityMatches(rarity, token)) return true;
  return false;
}

function scoreHit(name: string, setName: string, setCode: string, rarity: string, tokens: string[]): number {
  let score = 0;
  for (const t of tokens) {
    if (nameMatches(name, t) && words(name).some((w) => w === t || w.startsWith(t))) score += 8;
    else if (nameMatches(name, t)) score += 4;
    if (codeMatches(setCode, t)) score += 6;
    if (setNameMatches(setName, t) && !nameMatches(name, t)) score += 3;
    if (isRarityToken(t) && rarityMatches(rarity, t)) score += 5;
    else if (rarityMatches(rarity, t)) score += 2;
  }
  return score;
}

/** 0 = folded official name equals the query, then prefix, then shorter superstring matches. */
function nameCloseness(name: string, query: string): number {
  const q = foldName(query);
  const n = foldName(name);
  if (!q) return 3;
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  return 2;
}

/** Match specific printings. Every query word must hit the card name, set name or code, or rarity. */
export function matchPrintings(cards: SearchCard[], query: string, limit = 12): PrintingHit[] {
  const tokens = tokenizeQuery(query);
  if (!tokens.length) return [];
  const hits: PrintingHit[] = [];
  for (const card of cards) {
    for (const sp of card.printings) {
      const p = { ...sp, rarity: canonicalRarity(sp.setCode, sp.rarity) };
      if (!tokens.every((t) => tokenMatches(t, card.name, p.setName, p.setCode, p.rarity))) continue;
      hits.push({
        name: card.name,
        setName: p.setName,
        setCode: p.setCode,
        rarity: p.rarity,
        price: p.price,
        price1st: p.price1st,
        priceLe: p.priceLe,
        id: ygoPrintingId(p.setCode, p.rarity),
        score: scoreHit(card.name, p.setName, p.setCode, p.rarity, tokens),
      });
    }
  }
  hits.sort((a, b) => nameCloseness(a.name, query) - nameCloseness(b.name, query) || b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name) || a.setCode.localeCompare(b.setCode) || a.rarity.localeCompare(b.rarity));
  const seen = new Set<string>();
  const out: PrintingHit[] = [];
  for (const h of hits) {
    const key = `${h.name.toLowerCase()}|${h.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}

/** A set row matches the filter when every word hits the set code or the set name (Joey, SDJ, RA01). Rarity is not used here. */
export function setRowMatchesQuery(setCode: string, setName: string, query: string): boolean {
  const tokens = tokenizeQuery(query);
  if (!tokens.length) return true;
  return tokens.every((t) => codeMatches(setCode, t) || setNameMatches(setName, t));
}

/** Picker order: by set code (RA01 next to RA04, numbers in order), then rarity name. */
export function sortHitsBySetCode<T extends { setCode: string; rarity: string; name?: string }>(hits: T[]): T[] {
  return [...hits].sort((a, b) =>
    (a.name ?? '').localeCompare(b.name ?? '') ||
    a.setCode.localeCompare(b.setCode, 'en', { numeric: true, sensitivity: 'base' }) ||
    a.rarity.localeCompare(b.rarity));
}

/** Name words for a fname lookup: drop rarity and set codes (PSV-000, or abbreviations in `setAbbrevs`). */
export function nameQueryOf(query: string, setAbbrevs: Iterable<string> = []): string {
  const codes = new Set([...setAbbrevs].map((c) => c.toUpperCase()));
  return tokenizeQuery(query).filter((t) => {
    if (isRarityToken(t)) return false;
    // Card numbers (PSV-000) and digits, not hyphenated name words like five-headed.
    if (/[0-9]/.test(t)) return false;
    if (/^[a-z]{2,6}-[a-z]{0,2}$/i.test(t)) return false;
    if (codes.has(t.toUpperCase())) return false;
    return true;
  }).join(' ');
}

function setCodeTokensOf(query: string, setAbbrevs: Iterable<string> = []): string[] {
  const codes = new Set([...setAbbrevs].map((c) => c.toUpperCase()));
  return tokenizeQuery(query).filter((t) => {
    if (isRarityToken(t)) return false;
    if (/^[a-z]{2,6}-[a-z0-9]+$/i.test(t)) return true;
    if (codes.has(t.toUpperCase())) return true;
    return false;
  });
}

export function infosFromCollections(collections: Collection[]): SearchCard[] {
  const byName = new Map<string, SearchCard>();
  for (const col of collections) {
    for (const c of col.cards) {
      const key = c.name.toLowerCase();
      const rec = byName.get(key) ?? { name: c.name, printings: [] };
      const add = (setName: string, setCode: string, rarity: string, price: number | null, price1st?: number | null, priceLe?: number | null) => {
        if (!setCode && !rarity) return;
        const id = ygoPrintingId(setCode, rarity);
        if (rec.printings.some((p) => ygoPrintingId(p.setCode, p.rarity) === id)) return;
        rec.printings.push({ setName, setCode, rarity, price, price1st, priceLe });
      };
      if (c.printings?.length) {
        for (const p of c.printings) add(p.label || c.set || col.name, p.number, p.rarity, p.price, p.price1st, p.priceLe);
      } else {
        add(c.set || col.name, c.number, c.rarity, c.price);
      }
      byName.set(key, rec);
    }
  }
  return [...byName.values()];
}

function mergeCards(a: SearchCard[], b: SearchCard[]): SearchCard[] {
  const byName = new Map<string, SearchCard>();
  for (const src of [a, b]) {
    for (const c of src) {
      const key = c.name.toLowerCase();
      const rec = byName.get(key) ?? { name: c.name, printings: [] };
      for (const p of c.printings) {
        const id = ygoPrintingId(p.setCode, p.rarity);
        if (!rec.printings.some((x) => ygoPrintingId(x.setCode, x.rarity) === id)) rec.printings.push(p);
      }
      byName.set(key, rec);
    }
  }
  return [...byName.values()];
}

export function asSearch(info: CardInfo): SearchCard {
  return { name: info.name, printings: info.printings.map((p: Printing) => ({ setName: p.setName, setCode: p.setCode, rarity: p.rarity, price: p.price, price1st: p.price1st, priceLe: p.priceLe })) };
}

/**
 * Type-ahead search across cached YGOPRODeck printings (name, set, code, rarity).
 * One debounced network fname (and optionally a set list) only when the cache is thin.
 */
export async function searchPrintings(
  query: string,
  collections: Collection[] = [],
  opts: { allowNetwork?: boolean; limit?: number } = {},
): Promise<PrintingHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const limit = opts.limit ?? 12;
  let cards = mergeCards(infosFromCollections(collections), (await listCachedCardInfos()).map(asSearch));
  let hits = matchPrintings(cards, q, limit);
  if (hits.length >= limit || opts.allowNetwork === false) return hits;

  let abbrevs: string[] = [];
  try { abbrevs = (await getCardsets().catch(() => [])).map((s) => s.code); } catch { abbrevs = []; }

  const nameQ = nameQueryOf(q, abbrevs);
  if (nameQ.length >= 2) {
    try {
      const res = await searchCards(nameQ, 0, 20);
      cards = mergeCards(cards, res.cards.map(asSearch));
      hits = matchPrintings(cards, q, limit);
    } catch {
      // keep cache hits
    }
    if (hits.length >= 1) return hits;
  }

  const codes = setCodeTokensOf(q, abbrevs);
  if (codes.length) {
    try {
      const sets = await getCardsets();
      const wanted = codes.map((t) => t.toUpperCase().split('-')[0]);
      const matches = sets.filter((s) => wanted.includes(s.code.toUpperCase()) || wanted.some((w) => s.code.toUpperCase() === w));
      for (const s of matches.slice(0, 2)) {
        const list = await getCardsInSet(s.name);
        cards = mergeCards(cards, list.map(asSearch));
      }
      hits = matchPrintings(cards, q, limit);
    } catch {
      // keep what we have
    }
  }
  return hits;
}
