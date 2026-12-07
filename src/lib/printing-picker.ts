import type { Card } from './types';
import { canonicalRarity } from './rarity';
import { matchPrintings, setRowMatchesQuery, sortHitsBySetCode, type PrintingHit } from './printing-search';
import { ygoPrintingId } from './printings';
import { snapshotPrice, type PriceIndex } from './tcgcsv';
import { isTcgPrinting, type CardInfo } from './ygo';

/**
 * Printings offered when you change which printing of a card you own. This is built from the card itself, never from a
 * search across everything cached, so nothing the card has can go missing:
 *   1. every printing in the card's own YGOPRODeck record (card_sets), TCG ones;
 *   2. the printings already stored on the row (a sheet import, or one you picked before);
 *   3. every rarity the tcgcsv snapshot lists for any of those set numbers (a rarity TCGplayer sells that card data lacks).
 * Names are the tcgcsv spelling and prices come from the snapshot (a printing it doesn't list keeps the card-data price).
 * The typed filter only narrows this list by set code, set name or rarity.
 */
export function pickerChoices(opts: { info: CardInfo | null | undefined; card: Card; idx: PriceIndex | null | undefined; query?: string }): PrintingHit[] {
  const { info, card, idx } = opts;
  type P = { setName: string; setCode: string; rarity: string; price: number | null; price1st?: number | null; priceLe?: number | null };
  const byId = new Map<string, P>();
  const add = (p: P) => {
    if (!p.setCode) return;
    const rarity = canonicalRarity(p.setCode, p.rarity);
    const id = ygoPrintingId(p.setCode, rarity);
    const prev = byId.get(id);
    if (prev) {
      if (prev.price == null && p.price != null) prev.price = p.price;
      if (prev.price1st == null && p.price1st != null) prev.price1st = p.price1st;
      if (prev.priceLe == null && p.priceLe != null) prev.priceLe = p.priceLe;
      if (!prev.setName && p.setName) prev.setName = p.setName;
      return;
    }
    byId.set(id, { ...p, rarity });
  };

  const own = (info?.printings ?? []).filter((p) => isTcgPrinting(p));
  for (const p of own.length ? own : info?.printings ?? []) add(p);
  for (const p of card.printings ?? []) add({ setName: p.label, setCode: p.number, rarity: p.rarity, price: p.price, price1st: p.price1st, priceLe: p.priceLe });
  if (card.number) add({ setName: card.set ?? '', setCode: card.number, rarity: card.rarity ?? '', price: card.price ?? null });

  if (idx) {
    const names = new Map<string, string>();
    for (const p of byId.values()) if (p.setName && !names.has(p.setCode.toUpperCase())) names.set(p.setCode.toUpperCase(), p.setName);
    for (const code of new Set([...byId.values()].map((p) => p.setCode.toUpperCase()))) {
      for (const row of idx.get(code) ?? []) add({ setName: names.get(code) ?? '', setCode: row.number, rarity: row.rarity, price: row.price, price1st: row.price1st, priceLe: row.priceLe });
    }
    for (const p of byId.values()) {
      const hit = snapshotPrice(idx, p.setCode, p.rarity);
      if (hit) { p.price = hit.price ?? p.price; p.price1st = hit.price1st ?? null; p.priceLe = hit.priceLe ?? null; }
    }
  }

  const all = [...byId.values()];
  const q = (opts.query ?? '').trim();
  const hits = q
    ? matchPrintings([{ name: card.name, printings: all }], q, 500)
    : all.map((p) => ({ name: card.name, ...p, id: ygoPrintingId(p.setCode, p.rarity), score: 0 }));
  return sortHitsBySetCode(hits);
}

/**
 * How far to scroll (positive = down) when the picker opens under a row, so the row stays in view under the sticky header
 * and the picker (its search box first) stays above the bottom of the visible area, which shrinks when the keyboard opens.
 */
/** Visible picker chrome to keep on screen: title, search, and the first set row. */
export const PICKER_HEAD_PX = 220;

export function pickerScrollDelta(m: { rowTop: number; panelTop: number; panelBottom: number; viewportH: number; headerH: number }): number {
  const margin = 8;
  const rowDelta = m.rowTop - (m.headerH + margin); // negative: the row is under the header
  const needBottom = Math.min(m.panelBottom, m.panelTop + PICKER_HEAD_PX) + margin - m.viewportH; // title, search, first set row
  if (rowDelta < 0) return rowDelta;
  if (needBottom <= 0) return 0;
  return Math.min(needBottom, rowDelta);
}

export interface PickerSet {
  setCode: string;
  setName: string;
  rarities: PrintingHit[];
  /** True when this is the set already marked as owned on the row. */
  current: boolean;
}

export function currentSetCodeOf(card: Card): string {
  const fromMark = (card.ownedPrinting ?? '').split('|')[0];
  return (fromMark || card.number || '').toUpperCase();
}

/** Level 1 of the picker: one row per set code. The owned set is first and marked; the rest are in set-code order. */
export function pickerSets(opts: { info: CardInfo | null | undefined; card: Card; idx: PriceIndex | null | undefined; query?: string }): PickerSet[] {
  const hits = pickerChoices({ ...opts, query: undefined });
  const current = currentSetCodeOf(opts.card);
  const byCode = new Map<string, PickerSet>();
  for (const h of hits) {
    const key = h.setCode.toUpperCase();
    let g = byCode.get(key);
    if (!g) {
      g = { setCode: h.setCode, setName: h.setName, rarities: [], current: key === current };
      byCode.set(key, g);
    } else if (!g.setName && h.setName) g.setName = h.setName;
    g.rarities.push(h);
  }
  let sets = [...byCode.values()];
  const q = (opts.query ?? '').trim();
  if (q) sets = sets.filter((s) => setRowMatchesQuery(s.setCode, s.setName, q));
  sets.sort((a, b) => Number(b.current) - Number(a.current) || a.setCode.localeCompare(b.setCode, 'en', { numeric: true, sensitivity: 'base' }));
  return sets;
}

/** "RA01-EN016 · 25th Anniversary Rarity Collection · 7 rarities" */
export function pickerSetLabel(s: PickerSet): string {
  const n = s.rarities.length;
  return `${s.setCode} · ${s.setName || 'set'} · ${n} ${n === 1 ? 'rarity' : 'rarities'}`;
}
