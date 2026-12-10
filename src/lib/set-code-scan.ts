import type { Collection } from './types';
import type { SearchCard } from './printing-search';
import { asSearch, infosFromCollections } from './printing-search';
import { codePrefix } from './set-search';
import { getCardsInSet, getCardsets, listCachedCardInfos } from './ygo';

/** What the camera read, split into the three parts of a printed set code: MAMS-EN007 → MAMS / EN / 007. Region is '' for old codes (LOB-001). */
export interface RawCode { prefix: string; region: string; num: string }
/** A real-looking set code made from a raw read, and how many characters were corrected to get there. */
export interface ScanCandidate { code: string; fixes: number }

const DASHES = /[\u2010-\u2015\u2212_.~]/g;
// In the number, these letters are misread digits; in the region, these digits are misread letters.
const TO_DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', I: '1', L: '1', '|': '1', S: '5', B: '8', Z: '2' };
const TO_LETTER: Record<string, string> = { '0': 'O', '1': 'I', '5': 'S', '8': 'B', '2': 'Z' };
const SWAP: Record<string, string> = { O: '0', '0': 'O', I: '1', '1': 'I', S: '5', '5': 'S', B: '8', '8': 'B' };
const NUM = '[0-9OQDILSBZ|]';

/** Pull every set-code-shaped piece out of a line of OCR text. Loose on purpose: lookups against real card data do the real checking. */
export function extractRawCodes(text: string): RawCode[] {
  const t = text.toUpperCase().replace(DASHES, '-').replace(/\s*-\s*/g, '-');
  const out: RawCode[] = [];
  const add = (prefix: string, region: string, num: string) => {
    if (!out.some((o) => o.prefix === prefix && o.region === region && o.num === num)) out.push({ prefix, region, num });
  };
  // MAMS-EN007, MAMS EN007, RA03-EN 037
  for (const m of t.matchAll(new RegExp(`(?<![A-Z0-9])([A-Z0-9]{2,5})[- ]([A-Z0-9]{2}) ?(${NUM}{3})(?![A-Z0-9])`, 'g'))) add(m[1], m[2], m[3]);
  // MAMSEN007 (the dash was lost) when it stands alone
  for (const m of t.matchAll(new RegExp(`(?<![A-Z0-9])([A-Z0-9]{2,5}?)([A-Z0-9]{2})(${NUM}{3})(?![A-Z0-9])`, 'g'))) if (/^[A-Z0-9]{7,10}$/.test(m[0])) add(m[1], m[2], m[3]);
  // Old codes with no region: LOB-001, PSV-000
  for (const m of t.matchAll(new RegExp(`(?<![A-Z0-9-])([A-Z0-9]{2,5})-(${NUM}{3})(?![A-Z0-9])`, 'g'))) add(m[1], '', m[2]);
  return out;
}

/** Variants of a prefix with O/0, I/1, S/5, B/8 swapped, the as-read one first. Capped, since prefixes are 2–5 characters. */
function prefixVariants(prefix: string): { value: string; fixes: number }[] {
  let acc = [{ value: '', fixes: 0 }];
  for (const ch of prefix) {
    const alt = SWAP[ch];
    acc = acc.flatMap((a) => (alt ? [{ value: a.value + ch, fixes: a.fixes }, { value: a.value + alt, fixes: a.fixes + 1 }] : [{ value: a.value + ch, fixes: a.fixes }]));
  }
  return acc.sort((a, b) => a.fixes - b.fixes);
}

function fixPart(s: string, map: Record<string, string>, isRight: (c: string) => boolean): { value: string; fixes: number } | null {
  let fixes = 0;
  let value = '';
  for (const ch of s) {
    if (isRight(ch)) value += ch;
    else if (map[ch]) { value += map[ch]; fixes++; }
    else return null;
  }
  return { value, fixes };
}

/**
 * Real-looking codes for a raw read. The number is digits, the region is letters (so O/0, I/1, S/5, B/8 mix-ups are fixed there),
 * and the prefix is tried as read and with those swaps, keeping only prefixes of known sets when `knownPrefixes` is given.
 * Fewest corrections first.
 */
export function scanCandidates(raw: RawCode, knownPrefixes?: Set<string>): ScanCandidate[] {
  const num = fixPart(raw.num, TO_DIGIT, (c) => /[0-9]/.test(c));
  const region = raw.region ? fixPart(raw.region, TO_LETTER, (c) => /[A-Z]/.test(c)) : { value: '', fixes: 0 };
  if (!num || !region) return [];
  let prefixes = prefixVariants(raw.prefix);
  if (knownPrefixes?.size) {
    const known = prefixes.filter((p) => knownPrefixes.has(p.value));
    if (known.length) prefixes = known;
  }
  return prefixes.map((p) => ({ code: `${p.value}-${region.value}${num.value}`, fixes: p.fixes + region.fixes + num.fixes })).sort((a, b) => a.fixes - b.fixes);
}

/** Candidates for everything the camera read, best first, no repeats. */
export function candidatesFromTexts(texts: string[], knownPrefixes?: Set<string>): ScanCandidate[] {
  const all = texts.flatMap((t) => extractRawCodes(t)).flatMap((r) => scanCandidates(r, knownPrefixes));
  const seen = new Set<string>();
  return all.sort((a, b) => a.fixes - b.fixes).filter((c) => (seen.has(c.code) ? false : (seen.add(c.code), true)));
}

/** Tidy a hand-typed code: "mams en007", "MAMS–EN007" → MAMS-EN007. */
export function typedCode(s: string): string {
  const t = s.toUpperCase().replace(DASHES, '-').trim().replace(/\s*-\s*/g, '-').replace(/\s+/g, '-');
  const m = /^([A-Z0-9]{2,5})-?([A-Z]{2})([0-9]{3})$/.exec(t);
  return m ? `${m[1]}-${m[2]}${m[3]}` : t;
}

export const sameScanCode = (a: string, b: string) => a.toUpperCase().replace(/[^A-Z0-9]/g, '') === b.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Cards that have a printing with this exact set code (a code is one card; a few promo codes are shared). */
export function cardsWithCode(code: string, cards: SearchCard[]): SearchCard[] {
  return cards.filter((c) => c.printings.some((p) => sameScanCode(p.setCode, code)));
}

/** The set-code prefixes of everything the app knows about, to check a misread prefix against. */
export function knownPrefixesOf(collections: Collection[], setCodes: string[] = []): Set<string> {
  const out = new Set(setCodes.map((c) => c.toUpperCase()));
  for (const col of collections) {
    if (col.setCode) out.add(codePrefix(col.setCode));
    for (const c of col.cards) {
      if (c.number) out.add(codePrefix(c.number));
      for (const p of c.printings ?? []) if (p.number) out.add(codePrefix(p.number));
    }
  }
  out.delete('');
  return out;
}

export interface ScanResult {
  /** The code to show: the one that matched a card, else the best read. */
  code: string;
  /** Card name when the code matched, else ''. */
  name: string;
}

/** Hash path of the card page for a scanned printing; the page picks out that printing's rows. */
export function scanPath(name: string, code: string): string {
  return `/card/${encodeURIComponent(name)}?scan=${encodeURIComponent(code)}`;
}

/** Printings on the card page that are the scanned set code (every rarity of it, extended art included). */
export function printingsForScan<T extends { setCode: string }>(printings: T[], code: string): T[] {
  return printings.filter((p) => sameScanCode(p.setCode, code));
}

/** Check candidates against card data in order; first one with a card wins. Pure, so tests can run it without the network. */
export function resolveAgainst(cands: ScanCandidate[], cards: SearchCard[]): ScanResult {
  for (const c of cands) {
    const hit = cardsWithCode(c.code, cards)[0];
    if (hit) return { code: c.code, name: hit.name };
  }
  return { code: cands[0]?.code ?? '', name: '' };
}

/** Resolve what the camera read (or what was typed) to a card: local data first, then the set's card list from the card database. */
export async function resolveScan(texts: string[], collections: Collection[]): Promise<ScanResult> {
  let sets: { name: string; code: string }[] = [];
  try { sets = await getCardsets(); } catch { /* offline: use what the app already has */ }
  const cands = candidatesFromTexts(texts, knownPrefixesOf(collections, sets.map((s) => s.code))).slice(0, 12);
  if (!cands.length) return { code: '', name: '' };
  const local = infosFromCollections(collections);
  let cards = local;
  try { cards = [...local, ...(await listCachedCardInfos()).map(asSearch)]; } catch { /* keep collections */ }
  const first = resolveAgainst(cands, cards);
  if (first.name) return first;
  for (const c of cands.slice(0, 4)) {
    const prefix = codePrefix(c.code);
    const set = sets.find((s) => s.code.toUpperCase() === prefix);
    if (!set) continue;
    try {
      const list = (await getCardsInSet(set.name)).map(asSearch);
      const hit = cardsWithCode(c.code, list)[0];
      if (hit) return { code: c.code, name: hit.name };
    } catch { /* offline */ }
  }
  return first;
}
