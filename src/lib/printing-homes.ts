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
import { isAzBinder, SPECIAL_BINDER_ID } from './binder-dedupe';
import { matchSets, setPath } from './set-search';
import { rowKey } from './row-identity';
import { familyForCollection, numberMatchesSpec } from './reprint-editions';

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
    // vc58: a classic-set row holds whichever of its family's printings (Original / 25th Anniversary / Magic Ruler) he picked,
    // so every printing of that family is marked on this one row.
    const fam = familyForCollection(col)!;
    if (fam.printings.some((spec) => numberMatchesSpec(p.setCode, spec))) return true;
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


/** vc58: which family printing id a classic-set row is owned as (saved mark, else inferred from its number). */
export function familyOwnedId(col: Collection, card: Card): string | undefined {
  const fam = familyForCollection(col);
  if (!fam || !card.owned) return undefined;
  const saved = (card.ownedPrinting ?? '').trim();
  if (saved && fam.printings.some((s) => s.id === saved)) return saved;
  return ownedPrintingOf(card, col) ?? fam.printings[0]?.id;
}

function familyRowOwns(col: Collection, card: Card, p: PrintingPick): boolean {
  const fam = familyForCollection(col);
  if (!fam) return false;
  const spec = fam.printings.find((s) => numberMatchesSpec(p.setCode, s));
  if (!spec) return hitOwnsPrinting(card, col, p) || sameCode(card.number, p.setCode);
  return familyOwnedId(col, card) === spec.id;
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
        // vc58: a classic-set row owns only the family printing it is marked as (Original vs 25th Anniversary).
        const owned = !!card.owned && (familyForCollection(col) ? familyRowOwns(col, card, p) : true);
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
    const fam = familyForCollection(col);
    const spec = fam?.printings.find((sp) => numberMatchesSpec(p.setCode, sp));
    // vc58: classic set rows keep their own number (PSV-094); only the family mark (psv / psv-25th) changes.
    if (fam && spec) return [{ type: 'setOwnedPrinting', ...base, printingId: spec.id }];
    if (isBinderLike(col)) {
      const id = markIdForPrinting(col, p);
      if (id || canMarkPrintingOn(col, card, p)) return [{ type: 'setOwnedPrinting', ...base, printingId: id ?? rec.id, printing: rec }];
    }
    return [{ type: 'toggle', ...base }];
  }
  // vc59 (Devin: "the special binder adding twice when one should be sufficient"): an A-Z row for this card that is
  // listed under another printing (Spirit with Eyes of Blue needed as SDWD-EN033, marked as MP25-EN049) is still this
  // card's one A-Z entry. Fill it instead of adding a second row. Its own set number stays, so the row keeps its sync
  // identity; the chosen printing is saved as the owned printing.
  const az = collections.find((c) => c.id === SPECIAL_BINDER_ID || isAzBinder(c));
  const azRows = az ? az.cards.filter((x) => foldName(baseCardName(x.name)) === foldName(baseCardName(name))) : [];
  const azRow = azRows.find((x) => !x.owned) ?? azRows[0];
  if (az && azRow) {
    const id = markIdForPrinting(az, p) ?? rec.id;
    return [{ type: 'setOwnedPrinting', collectionId: az.id, cardId: azRow.id, rowKey: rowKey(azRow), printingId: id, printing: rec, keepNumber: true }];
  }
  // No row yet: put it in the tracked set for this code, else Special Binder (A-Z), else Personal Binder.
  const prefix = p.setCode.toUpperCase().split('-')[0];
  const setForCode = collections.find((c) => c.kind === 'set' && (c.setCode ?? '').toUpperCase().split('-')[0] === prefix);
  // vc58 (Devin: MAMO for Medius "shouldnt even show up for A to Z since it has a Duelist Advance copy"):
  // a set that does not list this card (e.g. Magnificent Monsters, which only holds the few copies he owns) is not
  // where a voluntary extra copy goes when the card already lives in another tracked set: keep it in A to Z.
  const livesInTrackedSet = collections.some((c) => c.kind === 'set' && c !== setForCode && c.id !== SPECIAL_BINDER_ID
    && c.cards.some((x) => foldName(baseCardName(x.name)) === foldName(baseCardName(name))));
  const dest = (setForCode && livesInTrackedSet && !setForCode.cards.some((x) => foldName(baseCardName(x.name)) === foldName(baseCardName(name)))
    ? undefined
    : setForCode)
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

/** vc58: where marking this printing owned would save it (an existing row's collection, else the new-row destination). */
export function markDestinationName(collections: readonly Collection[], name: string, p: PrintingPick): string {
  const homes = findPrintingHomes(collections, name, p);
  if (homes.length) return homes[0].col.name;
  const prefix = p.setCode.toUpperCase().split('-')[0];
  const setForCode = collections.find((c) => c.kind === 'set' && (c.setCode ?? '').toUpperCase().split('-')[0] === prefix);
  const want = foldName(baseCardName(name));
  const livesInTrackedSet = collections.some((c) => c.kind === 'set' && c !== setForCode && c.id !== SPECIAL_BINDER_ID
    && c.cards.some((x) => foldName(baseCardName(x.name)) === want));
  if (setForCode && !(livesInTrackedSet && !setForCode.cards.some((x) => foldName(baseCardName(x.name)) === want))) return setForCode.name;
  // vc59: an existing A-Z row for this card (any printing) is filled instead of a new row.
  const azExisting = collections.find((c) => (c.id === SPECIAL_BINDER_ID || isAzBinder(c)) && c.cards.some((x) => foldName(baseCardName(x.name)) === want));
  if (azExisting) return azExisting.name;
  return collections.find((c) => c.id === SPECIAL_BINDER_ID)?.name ?? collections.find((c) => isPersonalBinder(c))?.name ?? 'Special Binder (A-Z)';
}

/** vc58: the tracked set that already lists this card (owned or not), if any. */
export function trackedSetListing(collections: readonly Collection[], name: string): Collection | null {
  const want = foldName(baseCardName(name));
  const hits = collections.filter((c) => c.kind === 'set' && c.id !== SPECIAL_BINDER_ID && c.cards.some((x) => foldName(baseCardName(x.name)) === want));
  return hits.find((c) => c.cards.some((x) => x.owned && foldName(baseCardName(x.name)) === want)) ?? hits[0] ?? null;
}
