import { CONDITIONS, type Card, type CardCondition, type CardPrinting, type OwnedCopy, type OwnedEdition } from './types';
import { samePrintingId } from './rarity';

/**
 * Extra owned copies on one row (1.0.5.9). The main copy lives in the row's own fields (ownedPrinting,
 * ownedEdition, condition, qty, paid, basis, addedAt); every other copy is an OwnedCopy in extraOwned.
 */

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Parse extraOwned from a backup or sync file. Bad entries are skipped, good fields are all kept. */
export function parseExtraOwned(raw: unknown): OwnedCopy[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: OwnedCopy[] = [];
  for (const r of raw) {
    if (!isRec(r)) continue;
    const printing = str(r.printing);
    if (!printing) continue;
    const copy: OwnedCopy = { printing, number: str(r.number) ?? printing.split('|')[0], rarity: str(r.rarity) ?? '' };
    if (r.edition === '1st' || r.edition === 'unl' || r.edition === 'le') copy.edition = r.edition;
    if (CONDITIONS.includes(r.condition as CardCondition) && r.condition !== 'NM') copy.condition = r.condition as CardCondition;
    const qty = num(r.qty); if (qty != null && qty > 1) copy.qty = Math.floor(qty);
    const paid = num(r.paid); if (paid != null && paid >= 0) copy.paid = paid;
    const basis = num(r.basis); if (basis != null && basis >= 0) copy.basis = basis;
    for (const k of ['addedAt', 'ownedUpdatedAt', 'slotUpdatedAt', 'from'] as const) { const v = str(r[k]); if (v) copy[k] = v; }
    const page = num(r.page); if (page != null) copy.page = page;
    const slot = num(r.slot); if (slot != null) copy.slot = slot;
    out.push(copy);
  }
  return out.length ? out : undefined;
}

/** Does the row own this printing, as its main copy or as an extra one? */
export function ownsPrinting(card: Card, printingId: string, mainPrinting?: string): { main: boolean; extra: number } {
  const main = card.owned && !!mainPrinting && samePrintingId(mainPrinting, printingId);
  const extra = card.owned ? (card.extraOwned ?? []).findIndex((x) => samePrintingId(x.printing, printingId)) : -1;
  return { main, extra };
}

/** The row with one extra copy added (another rarity of the same code). Market basis when no paid price. */
export function addExtraCopy(card: Card, p: Pick<CardPrinting, 'id' | 'number' | 'rarity' | 'price'>, ts: string, edition?: OwnedEdition): Card {
  const copy: OwnedCopy = { printing: p.id, number: p.number || card.number, rarity: p.rarity, addedAt: ts, ownedUpdatedAt: ts };
  if (edition && edition !== 'unl') copy.edition = edition;
  if (p.price != null && p.price > 0) copy.basis = Math.round(p.price * 100) / 100;
  return { ...card, extraOwned: [...(card.extraOwned ?? []), copy], ownedUpdatedAt: ts };
}

/** The row with the extra copy at `index` removed. */
export function removeExtraCopy(card: Card, index: number, ts: string): Card {
  const rest = (card.extraOwned ?? []).filter((_, i) => i !== index);
  return { ...card, extraOwned: rest.length ? rest : undefined, ownedUpdatedAt: ts };
}

/**
 * Every owned copy on the row as a card-shaped value (main first), for worth, Portfolio and counts.
 * An unchecked row owns nothing, even if it still remembers extra copies (a re-check brings them back).
 */
export function ownedCopiesOf(card: Card): Card[] {
  if (!card.owned) return [];
  const extras = card.extraOwned ?? [];
  if (!extras.length) return [card];
  const base: Card = { ...card, extraOwned: undefined };
  return [base, ...extras.map((x): Card => ({
    ...base,
    number: x.number || card.number,
    rarity: x.rarity || card.rarity,
    ownedPrinting: x.printing,
    ownedEdition: x.edition,
    condition: x.condition,
    qty: x.qty,
    paid: x.paid,
    basis: x.basis,
    addedAt: x.addedAt ?? card.addedAt,
    page: x.page ?? card.page,
    slot: x.slot ?? card.slot,
  }))];
}

/** Copies owned on the row: main qty plus every extra copy's qty. */
export function ownedQty(card: Card): number {
  return ownedCopiesOf(card).reduce((n, c) => n + (c.qty ?? 1), 0);
}

const COPY_KEYS = ['printing', 'number', 'rarity', 'edition', 'condition', 'qty', 'paid', 'basis', 'addedAt', 'ownedUpdatedAt', 'page', 'slot', 'slotUpdatedAt', 'from'] as const;
/** Same copies in a fixed key order, for comparing documents (sync fingerprint). */
export function canonicalExtraOwned(list: OwnedCopy[] | undefined): Record<string, unknown>[] | null {
  if (!list?.length) return null;
  return list.map((x) => Object.fromEntries(COPY_KEYS.filter((k) => x[k] !== undefined).map((k) => [k, x[k]])));
}
