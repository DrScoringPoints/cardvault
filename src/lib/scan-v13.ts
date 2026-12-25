import type { Card, CardPrinting, Collection } from './types';
import { canonicalRarity, samePrintingId } from './rarity';
import { setRarityVariants, ygoPrintingId } from './printings';
import { rowKey } from './row-identity';
import { rowOwnsRarity } from './extra-owned';
import type { PriceIndex } from './tcgcsv';
import { SPECIAL_BINDER_ID, type MainSetHit } from './binder-dedupe';

export interface ParsedSetCode {
  code: string;
  exact: boolean;
  raw: string;
}

const REGIONS = '(?:EN|E|FR|DE|IT|SP|PT|JP|AE|KR)';
const EXACT_DASH = new RegExp(`(?:^|[^A-Z0-9])([A-Z0-9]{2,4})-(${REGIONS}?)(\\d{3})(?![A-Z0-9])`);
const NO_DASH_REGION = new RegExp(`(?:^|[^A-Z0-9])([A-Z0-9]{2,4})(${REGIONS})(\\d{3})(?![A-Z0-9])`);
const FUZZY_CODE = /(?:^|[^A-Z0-9])([A-Z0-9]{2,4})\s*[-–—‐_.~ ]\s*([A-Z0-9|]{0,2}?)\s*(?=[0-9ODILSBZG|]{0,2}[0-9])([0-9ODILSBZG|]{3})(?![A-Z0-9])/;

const DIGIT_FIX: Record<string, string> = {
  O: '0', D: '0', I: '1', L: '1', '|': '1', S: '5', B: '8', Z: '2', G: '6',
};
const REGION_FIX: Record<string, string> = {
  E: 'E', N: 'N', F: 'E', '3': 'E', H: 'N', M: 'N',
};

/**
 * Strict 1.0.5.13 set-code parser: word-bounded, requires at least one real digit in the 3-char number
 * so card names like "KASHTIRA BIG BANG" never parse as set codes, and repairs shiny-card OCR look-alikes.
 */
export function parseScannedSetCode(text: string): ParsedSetCode | null {
  const lines = text.toUpperCase().replace(/[–—‐\u00B7\u2022]/g, '-').split(/\r?\n/);
  for (const line of lines) {
    const m = EXACT_DASH.exec(line);
    if (m) return { code: `${m[1]}-${m[2]}${m[3]}`, exact: true, raw: line.trim() };
  }
  for (const line of lines) {
    const m = NO_DASH_REGION.exec(line);
    if (m) return { code: `${m[1]}-${m[2]}${m[3]}`, exact: false, raw: line.trim() };
  }
  for (const line of lines) {
    const m = FUZZY_CODE.exec(line);
    if (!m) continue;
    const digits = m[3].split('').map((c) => DIGIT_FIX[c] ?? c).join('');
    let region = m[2].replace('|', 'I');
    if (region && !new RegExp(`^${REGIONS}$`).test(region)) {
      region = region.split('').map((c) => REGION_FIX[c] ?? c).join('');
    }
    if ((!region || new RegExp(`^${REGIONS}$`).test(region)) && /^\d{3}$/.test(digits)) {
      return { code: `${m[1]}-${region}${digits}`, exact: false, raw: line.trim() };
    }
  }
  return null;
}

const PREFIX_SWAPS: Record<string, string[]> = {
  O: ['0'], '0': ['O', 'D'], D: ['0'],
  I: ['1'], L: ['1'], '1': ['I', 'L'], '|': ['1'],
  S: ['5'], '5': ['S'], B: ['8'], '8': ['B'],
  Z: ['2'], '2': ['Z'], G: ['6'], '6': ['G'],
};

function prefixVariants(prefix: string): string[] {
  let out = [''];
  for (const ch of prefix.toUpperCase()) {
    const choices = [ch, ...(PREFIX_SWAPS[ch] ?? [])];
    out = out.flatMap((p) => choices.map((c) => p + c));
  }
  const upper = prefix.toUpperCase();
  return [...new Set(out)].filter((v) => v !== upper);
}

/** Fix OCR look-alikes in the set prefix (e.g. RAO4-EN285 -> RA04-EN285) when exactly one variant exists. */
export function correctSetCodePrefix(parsed: ParsedSetCode, known: (code: string) => boolean): ParsedSetCode {
  const upper = parsed.code.toUpperCase();
  if (known(upper)) return parsed;
  const dash = upper.indexOf('-');
  if (dash <= 0) return parsed;
  const prefix = upper.slice(0, dash);
  const rest = upper.slice(dash);
  const hits = prefixVariants(prefix).map((p) => p + rest).filter((c) => known(c));
  return hits.length === 1 ? { ...parsed, code: hits[0], exact: false } : parsed;
}

export interface ScanCandidate {
  name: string;
  printing: CardPrinting;
}

export function findScanCandidates(code: string, collections: Collection[], priceIndex?: PriceIndex | null): ScanCandidate[] {
  const upper = code.toUpperCase();
  const out: ScanCandidate[] = [];
  const seen = new Set<string>();
  const add = (name: string, printing: CardPrinting) => {
    const key = `${name.toLowerCase()}|${printing.id.toLowerCase()}`;
    if (seen.has(key) || out.some((x) => x.name.toLowerCase() === name.toLowerCase() && samePrintingId(x.printing.id, printing.id))) return;
    seen.add(key);
    out.push({ name, printing });
  };
  for (const col of collections) {
    for (const card of col.cards) {
      if ((card.number || '').toUpperCase() === upper) {
        for (const v of setRarityVariants(card)) add(card.name, v);
      }
    }
  }
  if (priceIndex && out.length) {
    const name = out[0].name;
    if (out.every((x) => x.name === name)) {
      for (const row of priceIndex.get(upper) ?? []) {
        const rarity = canonicalRarity(upper, row.rarity);
        add(name, {
          id: ygoPrintingId(upper, rarity),
          label: out[0].printing.label,
          number: upper,
          rarity,
          price: row.price ?? null,
          price1st: row.price1st ?? null,
          priceLe: row.priceLe ?? null,
        });
      }
    }
  }
  return out;
}

export function cardOwnsPrinting(collections: Collection[], name: string, printingId: string): boolean {
  const lower = name.toLowerCase();
  for (const col of collections) {
    for (const card of col.cards) {
      if (!card.owned || card.name.toLowerCase() !== lower) continue;
      if (rowOwnsRarity(card, printingId)) return true;
    }
  }
  return false;
}

export class RecentScanGate {
  readonly windowMs: number;
  private readonly seen = new Map<string, number>();

  constructor(windowMs = 10_000) {
    this.windowMs = windowMs;
  }

  static keyOf(code: string, candidates: ScanCandidate[]): string {
    return candidates.length === 1 ? candidates[0].printing.id.toLowerCase() : code.toUpperCase();
  }

  recent(key: string, now: number): boolean {
    const at = this.seen.get(key);
    return at != null && now - at < this.windowMs;
  }

  mark(key: string, now: number) {
    this.seen.set(key, now);
    for (const [k, at] of this.seen) {
      if (now - at >= this.windowMs) this.seen.delete(k);
    }
  }

  forget(key: string) {
    this.seen.delete(key);
  }
}

export type ScanDecision =
  | { kind: 'duplicate'; key: string; code: string }
  | { kind: 'not-found'; key: string; code: string }
  | { kind: 'open'; key: string; code: string; name: string | null; why: 'fuzzy' | 'several' | 'owned' }
  | { kind: 'auto-add'; key: string; code: string; candidate: ScanCandidate };

export function decideScan(
  parsed: ParsedSetCode,
  candidates: ScanCandidate[],
  collections: Collection[],
  gate: RecentScanGate,
  now: number,
): ScanDecision {
  const key = RecentScanGate.keyOf(parsed.code, candidates);
  if (gate.recent(key, now) || gate.recent(parsed.code.toUpperCase(), now)) {
    return { kind: 'duplicate', key, code: parsed.code };
  }
  if (!candidates.length) return { kind: 'not-found', key, code: parsed.code };
  const singleName = new Set(candidates.map((c) => c.name)).size === 1 ? candidates[0].name : null;
  if (!parsed.exact) return { kind: 'open', key, code: parsed.code, name: singleName, why: 'fuzzy' };
  if (candidates.length > 1) return { kind: 'open', key, code: parsed.code, name: singleName, why: 'several' };
  const cand = candidates[0];
  if (cardOwnsPrinting(collections, cand.name, cand.printing.id)) {
    return { kind: 'open', key, code: parsed.code, name: cand.name, why: 'owned' };
  }
  return { kind: 'auto-add', key, code: parsed.code, candidate: cand };
}

export interface ScanDestination {
  collectionId: string;
  rowKey: string | null;
  prev: Card | null;
  newCard?: Card;
  /** vc59: fill an existing A-Z row without changing its set number. */
  keepNumber?: boolean;
}

function makeScannedCard(collectionId: string, cand: ScanCandidate, setLabel: string, ts: string): Card {
  return {
    id: `${collectionId}:scan-${Date.parse(ts) || 0}`,
    number: cand.printing.number,
    name: cand.name,
    rarity: cand.printing.rarity,
    price: cand.printing.price,
    owned: true,
    ownedPrinting: cand.printing.id,
    ownedUpdatedAt: ts,
    addedAt: ts,
    set: setLabel || undefined,
    printings: [cand.printing],
  };
}

export function pickScanDestination(collections: Collection[], cand: ScanCandidate, ts: string): ScanDestination | null {
  const num = cand.printing.number.toUpperCase();
  const prefix = num.split('-')[0];
  const setCol = collections.find((c) => c.kind === 'set' && (c.setCode ?? '').toUpperCase().split('-')[0] === prefix);
  const lowerName = cand.name.toLowerCase();
  if (setCol) {
    const existing = setCol.cards.find((c) => (c.number || '').toUpperCase() === num && c.name.toLowerCase() === lowerName);
    if (existing) return { collectionId: setCol.id, rowKey: rowKey(existing), prev: existing };
    return { collectionId: setCol.id, rowKey: null, prev: null, newCard: makeScannedCard(setCol.id, cand, setCol.name, ts) };
  }
  const az = collections.find((c) => c.id === SPECIAL_BINDER_ID);
  if (az) {
    // vc59: a card that already has a Special Binder (A-Z) row (needed or owned, any printing) fills that row
    // instead of getting a second A-Z entry. The row keeps its own set number.
    const base = (n: string) => n.replace(/\s*\((?:extended art|alternate art|alt art)\)\s*$/i, '').trim().toLowerCase();
    const rows = az.cards.filter((c) => base(c.name) === base(cand.name));
    const existing = rows.find((c) => !c.owned) ?? rows[0];
    if (existing) return { collectionId: az.id, rowKey: rowKey(existing), prev: existing, keepNumber: true };
    return { collectionId: az.id, rowKey: null, prev: null, newCard: makeScannedCard(az.id, cand, cand.printing.label, ts) };
  }
  return null;
}

export function notNeededMessage(code: string, name: string, hit: MainSetHit): string {
  const detail = hit.owned
    ? `${hit.collection.name} already has ${name} (${hit.number})`
    : `${name} is needed for ${hit.collection.name} (${hit.number})`;
  return `${code.toUpperCase()} is not needed. ${detail}, so it was not added to Special Binder.`;
}
