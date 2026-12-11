import type { Card, CardPrinting, Collection } from './types';
import { canonicalRarity, samePrintingId } from './rarity';
import { ownedPrintingOf, setRarityVariants, ygoPrintingId } from './printings';
import { ownsPrinting } from './extra-owned';
import { rowKey } from './row-identity';
import { AZ_ID } from './az-binder';
import type { PriceIndex } from './tcgcsv';

/**
 * Camera set-code scanner logic (1.0.5.9). The phone reads text with on-device ML Kit and hands the raw text here;
 * everything that decides what happens to the collection is in this file so it can be tested.
 *
 * Beat 1.0.5.8 fix-first:
 *  #1 duplicates: the guard is keyed by printing (set code + rarity), not card name, with a time window, and the web
 *     side also refuses to auto-add a printing that is already owned (it opens the card instead).
 *  #2 only an exact read auto-adds. A read that needed any correction (O->0, I->1, a space for the dash...) opens the
 *     card panel so the code can be checked by eye.
 */

export interface ScanRead {
  /** Normalised set code, e.g. MZMU-EN020. */
  code: string;
  /** True only when the code was printed in the text exactly as returned, with no character corrected. */
  exact: boolean;
  /** The text the code came from (for the "read as" note). */
  raw: string;
}

const REGIONS = '(?:EN|E|FR|DE|IT|SP|PT|JP|AE|KR)';
const EXACT = new RegExp(`(?:^|[^A-Z0-9])([A-Z0-9]{2,4})-(${REGIONS}?)(\\d{3})(?![A-Z0-9])`);
// Loose: any separator, OCR look-alikes in the digits and the region.
const LOOSE = /(?:^|[^A-Z0-9])([A-Z0-9]{2,4})\s*[-–—‐_.~ ]\s*([A-Z0-9|]{0,2}?)\s*([0-9ODILSBZG|]{3})(?![A-Z0-9])/;

const DIGIT_FIX: Record<string, string> = { O: '0', D: '0', I: '1', L: '1', '|': '1', S: '5', B: '8', Z: '2', G: '6' };
const REGION_FIX: Record<string, string> = { E: 'E', N: 'N', F: 'E', '3': 'E', H: 'N', M: 'N' };

/** Find a set code in recognised text. Returns null when nothing code-like is there. */
export function parseScanText(text: string): ScanRead | null {
  const lines = text.toUpperCase().replace(/[–—‐]/g, '-').split(/\r?\n/);
  for (const line of lines) {
    const m = EXACT.exec(line);
    if (m) return { code: `${m[1]}-${m[2]}${m[3]}`, exact: true, raw: line.trim() };
  }
  for (const line of lines) {
    const m = LOOSE.exec(line);
    if (!m) continue;
    const digits = m[3].split('').map((ch) => DIGIT_FIX[ch] ?? ch).join('');
    let region = m[2].replace('|', 'I');
    if (region && !new RegExp(`^${REGIONS}$`).test(region)) region = region.split('').map((ch) => REGION_FIX[ch] ?? ch).join('');
    if (region && !new RegExp(`^${REGIONS}$`).test(region)) continue;
    if (!/^\d{3}$/.test(digits)) continue;
    return { code: `${m[1]}-${region}${digits}`, exact: false, raw: line.trim() };
  }
  return null;
}

/** One card a scanned code can mean. A code with two rarities (Collector's Rare / Super Rare) is two candidates. */
export interface ScanCandidate {
  name: string;
  printing: CardPrinting;
}

/** Candidates from what the app already has: set rows (and other rows) listing this code, plus snapshot rarities. */
export function localCandidates(code: string, collections: Collection[], idx?: PriceIndex | null): ScanCandidate[] {
  const num = code.toUpperCase();
  const out: ScanCandidate[] = [];
  const seen = new Set<string>();
  const add = (name: string, p: CardPrinting) => {
    const k = `${name.toLowerCase()}|${p.id.toLowerCase()}`;
    if (seen.has(k) || out.some((c) => c.name.toLowerCase() === name.toLowerCase() && samePrintingId(c.printing.id, p.id))) return;
    seen.add(k);
    out.push({ name, printing: p });
  };
  for (const col of collections) {
    for (const card of col.cards) {
      if ((card.number || '').toUpperCase() !== num) continue;
      for (const p of setRarityVariants(card)) add(card.name, p);
    }
  }
  if (idx && out.length) {
    // The snapshot may list another rarity for the same code (MZMU-EN020 Super Rare next to Collector's Rare).
    const name = out[0].name;
    if (out.every((c) => c.name === name)) {
      for (const row of idx.get(num) ?? []) {
        const rarity = canonicalRarity(num, row.rarity);
        add(name, { id: ygoPrintingId(num, rarity), label: out[0].printing.label, number: num, rarity, price: row.price ?? null, price1st: row.price1st ?? null, priceLe: row.priceLe ?? null });
      }
    }
  }
  return out;
}

/** Is this printing of this card owned anywhere (main copy or extra copy)? */
export function printingOwned(collections: Collection[], name: string, printingId: string): boolean {
  const n = name.toLowerCase();
  for (const col of collections) {
    for (const card of col.cards) {
      if (!card.owned || card.name.toLowerCase() !== n) continue;
      const own = ownsPrinting(card, printingId, ownedPrintingOf(card, col));
      if (own.main || own.extra >= 0) return true;
    }
  }
  return false;
}

/** Remembers what was just handled so the same printing still in front of the camera is not added twice. */
export class ScanGuard {
  private seen = new Map<string, number>();
  constructor(private windowMs = 10_000) {}
  /** Key: the printing when the code means exactly one, otherwise the code. Never the card name. */
  static keyOf(code: string, candidates: ScanCandidate[]): string {
    return candidates.length === 1 ? candidates[0].printing.id.toLowerCase() : code.toUpperCase();
  }
  recent(key: string, now: number): boolean {
    const t = this.seen.get(key);
    return t != null && now - t < this.windowMs;
  }
  mark(key: string, now: number): void {
    this.seen.set(key, now);
    for (const [k, t] of this.seen) if (now - t >= this.windowMs) this.seen.delete(k);
  }
  forget(key: string): void { this.seen.delete(key); }
}

export type ScanPlan =
  | { kind: 'duplicate'; key: string; code: string }
  | { kind: 'auto-add'; key: string; code: string; candidate: ScanCandidate }
  | { kind: 'open'; key: string; code: string; name: string | null; why: 'fuzzy' | 'several' | 'owned' }
  | { kind: 'not-found'; key: string; code: string };

/** What a read should do. Only an exact read of a code with exactly one unowned printing is added by itself. */
export function planScan(read: ScanRead, candidates: ScanCandidate[], collections: Collection[], guard: ScanGuard, now: number): ScanPlan {
  const key = ScanGuard.keyOf(read.code, candidates);
  if (guard.recent(key, now) || guard.recent(read.code.toUpperCase(), now)) return { kind: 'duplicate', key, code: read.code };
  if (!candidates.length) return { kind: 'not-found', key, code: read.code };
  const names = new Set(candidates.map((c) => c.name));
  const name = names.size === 1 ? candidates[0].name : null;
  if (!read.exact) return { kind: 'open', key, code: read.code, name, why: 'fuzzy' };
  if (candidates.length > 1) return { kind: 'open', key, code: read.code, name, why: 'several' };
  const only = candidates[0];
  if (printingOwned(collections, only.name, only.printing.id)) return { kind: 'open', key, code: read.code, name: only.name, why: 'owned' };
  return { kind: 'auto-add', key, code: read.code, candidate: only };
}

/** Where an auto-add lands: the started-or-not set collection for the code if there is one, else the A-Z binder. */
export interface ScanTarget {
  collectionId: string;
  /** Row key of an existing row to mark, or null when a new row is added. */
  rowKey: string | null;
  /** The row before the add (for Undo), or null when the row is new. */
  prev: Card | null;
  /** The row to add when rowKey is null. */
  newCard?: Card;
}

export function scanTarget(collections: Collection[], c: ScanCandidate, ts: string): ScanTarget | null {
  const num = c.printing.number.toUpperCase();
  const prefix = num.split('-')[0];
  const set = collections.find((col) => col.kind === 'set' && (col.setCode ?? '').toUpperCase().split('-')[0] === prefix);
  const name = c.name.toLowerCase();
  if (set) {
    const row = set.cards.find((x) => (x.number || '').toUpperCase() === num && x.name.toLowerCase() === name);
    if (row) return { collectionId: set.id, rowKey: rowKey(row), prev: row };
    return { collectionId: set.id, rowKey: null, prev: null, newCard: newRow(set.id, c, set.name, ts) };
  }
  const az = collections.find((col) => col.id === AZ_ID);
  if (!az) return null;
  return { collectionId: az.id, rowKey: null, prev: null, newCard: newRow(az.id, c, c.printing.label, ts) };
}

function newRow(colId: string, c: ScanCandidate, setName: string, ts: string): Card {
  return {
    id: `${colId}:scan-${Date.parse(ts) || 0}`,
    number: c.printing.number,
    name: c.name,
    rarity: c.printing.rarity,
    price: c.printing.price,
    owned: true,
    ownedPrinting: c.printing.id,
    ownedUpdatedAt: ts,
    addedAt: ts,
    set: setName || undefined,
    printings: [c.printing],
  };
}
