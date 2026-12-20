import type { Card, CardPrinting, Collection, OwnedEdition } from './types';
import { foldName } from './name-search';
import { baseCardName } from './search-popup';
import type { AllPrintingRow } from './all-printings';
import { canonicalRarity, samePrintingId } from './rarity';
import {
  canMarkPrintingOn, hitOwnsPrinting, markIdForPrinting, ownedEditionOf, ownedPrintingOf,
  rowOwnsPrinting, usesNamePrintings, usesSetRarityChoice, ygoPrintingId,
} from './printings';
import { extraIndex, primaryPrintingId } from './extra-owned';
import { isPersonalBinder } from './binders';
import { SPECIAL_BINDER_ID } from './binder-dedupe';
import { matchSets, setPath } from './set-search';
import { rowKey } from './row-identity';
import { familyForCollection } from './reprint-editions';

/**
 * vc55 (Devin: "make sure I can select any set from the card page if I own or dont own"):
 * where one All Printings tile (set code + rarity) lives in his collections, and what to save when he marks it.
 */

export type PrintingPick = Pick<AllPrintingRow, 'setCode' | 'setName' | 'rarity' | 'price'>;

export interface PrintingHome {
  col: Collection;
  card: Card;
  /** Owned as exactly this set code + rarity. */
  owned: boolean;
  /** Owned as an extra rarity of a plain set row (1.0.5.8): its own qty / edition. */
  extra: boolean;
  qty: number;
  edition: OwnedEdition;
}

const codeOf = (c: string | undefined) => (c ?? '').trim().toUpperCase().replace(/-EN(?=\d)/, '-');
export const sameCode = (a: string | undefined, b: string | undefined) => !!a && !!b && codeOf(a) === codeOf(b);
const sameRarity = (code: string, a: string | undefined, b: string | undefined) =>
  canonicalRarity(code, a ?? '').toLowerCase() === canonicalRarity(code, b ?? '').toLowerCase();

export function printingRecord(p: PrintingPick): CardPrinting {
  return { id: ygoPrintingId(p.setCode, p.rarity), label: p.setName, number: p.setCode, rarity: p.rarity, price: p.price };
}

const isBinderLike = (col: Collection) => !!familyForCollection(col) || usesNamePrintings(col);

/** Does this binder / custom / reprint-family row stand for this printing? */
function binderRowIsPrinting(col: Collection, card: Card, p: PrintingPick): boolean {
  const want = ygoPrintingId(p.setCode, p.rarity);
  if (familyForCollection(col)) {
    const mark = markIdForPrinting(col, p);
    if (mark) return samePrintingId(ownedPrintingOf(card, col) ?? '', mark) || (!card.ownedPrinting && sameCode(card.number, p.setCode));
  }
  if (card.owned && card.ownedPrinting && card.ownedPrinting.includes('|')) {
    const [code, ...rar] = card.ownedPrinting.split('|');
    if (samePrintingId(card.ownedPrinting, want) || (sameCode(code, p.setCode) && sameRarity(p.setCode, rar.join('|'), p.rarity))) return true;
    if (card.owned) return false;
  }
  return sameCode(card.number, p.setCode) && (!card.rarity || !p.rarity || sameRarity(p.setCode, card.rarity, p.rarity));
}

/** Every collection row that stands for this printing, owned ones first. */
export function findPrintingHomes(collections: readonly Collection[], name: string, p: PrintingPick): PrintingHome[] {
  // Extended / alternate art rows are stored as "<name> (extended art)" while the API names the base card.
  const want = foldName(baseCardName(name));
  const out: PrintingHome[] = [];
  for (const col of collections) {
    for (const card of col.cards) {
      if (foldName(baseCardName(card.name)) !== want) continue;
      if (isBinderLike(col)) {
        if (!binderRowIsPrinting(col, card, p)) continue;
        const owned = !!card.owned && (familyForCollection(col) ? hitOwnsPrinting(card, col, p) || sameCode(card.number, p.setCode) : true);
        out.push({ col, card, owned, extra: false, qty: card.qty ?? 1, edition: ownedEditionOf(card) ?? 'unl' });
      } else if (usesSetRarityChoice(col)) {
        if (!sameCode(card.number, p.setCode)) continue;
        const owned = rowOwnsPrinting(col, card, p);
        const id = ygoPrintingId(p.setCode, p.rarity);
        const xi = extraIndex(card, id);
        const extra = owned && xi >= 0 && !(card.owned && samePrintingId(primaryPrintingId(card), id));
        const e = extra ? card.extraOwned![xi] : null;
        out.push({
          col, card, owned, extra,
          qty: (e ? e.qty : card.qty) ?? 1,
          edition: (e ? e.ownedEdition : ownedEditionOf(card)) ?? 'unl',
        });
      } else if (sameCode(card.number, p.setCode)) {
        out.push({ col, card, owned: !!card.owned, extra: false, qty: card.qty ?? 1, edition: ownedEditionOf(card) ?? 'unl' });
      }
    }
  }
  return out.sort((a, b) => Number(b.owned) - Number(a.owned));
}

/** The tracked set (or collection) this printing's set code opens, if any. */
export function setLinkForPrinting(collections: Collection[], setCode: string): { path: string; name: string } | null {
  if (!setCode) return null;
  const hits = matchSets(setCode, collections);
  const h = hits.find((x) => x.via !== 'contained') ?? hits[0];
  return h ? { path: setPath(h), name: h.name } : null;
}

type Action = Record<string, unknown> & { type: string };

/** Actions that mark this printing owned. */
export function markOwnedActions(collections: readonly Collection[], name: string, p: PrintingPick, ts = new Date().toISOString()): Action[] {
  const homes = findPrintingHomes(collections, name, p);
  if (homes.some((h) => h.owned)) return [];
  const rec = printingRecord(p);
  const home = homes[0];
  if (home) {
    const { col, card } = home;
    const base = { collectionId: col.id, cardId: card.id, rowKey: rowKey(card) };
    if (usesSetRarityChoice(col)) return [{ type: 'setOwnedPrinting', ...base, printingId: rec.id, printing: rec, addRarity: true }];
    if (isBinderLike(col)) {
      const id = markIdForPrinting(col, p);
      if (id || canMarkPrintingOn(col, card, p)) return [{ type: 'setOwnedPrinting', ...base, printingId: id ?? rec.id, printing: rec }];
    }
    return [{ type: 'toggle', ...base }];
  }
  // No row yet: put it in the tracked set for this code, else Special Binder (A-Z), else Personal Binder.
  const prefix = p.setCode.toUpperCase().split('-')[0];
  const dest = collections.find((c) => c.kind === 'set' && (c.setCode ?? '').toUpperCase().split('-')[0] === prefix)
    ?? collections.find((c) => c.id === SPECIAL_BINDER_ID)
    ?? collections.find((c) => isPersonalBinder(c));
  if (!dest) return [];
  const newCard: Card = {
    id: dest.id + ':cardpage-' + (Date.parse(ts) || 0),
    number: p.setCode, name, rarity: p.rarity, price: p.price, owned: true,
    ownedPrinting: rec.id, ownedUpdatedAt: ts, addedAt: ts, set: p.setName || undefined, printings: [rec],
  };
  return [{ type: 'addCard', collectionId: dest.id, card: newCard }];
}

/** Actions that make this printing not owned (every row that owns it). */
export function markUnownedActions(collections: readonly Collection[], name: string, p: PrintingPick): Action[] {
  const out: Action[] = [];
  for (const h of findPrintingHomes(collections, name, p)) {
    if (!h.owned) continue;
    const base = { collectionId: h.col.id, cardId: h.card.id, rowKey: rowKey(h.card) };
    if (h.extra) out.push({ type: 'extraRarity', ...base, printingId: ygoPrintingId(p.setCode, p.rarity), op: 'remove' });
    else if (h.card.owned) out.push({ type: 'toggle', ...base });
  }
  return out;
}
