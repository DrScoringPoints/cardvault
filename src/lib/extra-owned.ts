import type { Card, CardPrinting, Collection, ExtraOwned, OwnedEdition } from './types';
import { canonicalPrintingId, samePrintingId } from './rarity';
import { ownedPrintingOf, priceFor, setOwnedVariant, setRarityVariants, usesSetRarityChoice, ygoPrintingId } from './printings';
import { freshBasis } from './stats';
import { editionForPrinting } from './limited-edition';

/**
 * Several rarities of one set code, owned separately (1.0.5.8). The row's own owned fields are the primary rarity and are never
 * rewritten by these helpers; every other owned rarity is an entry in `extraOwned`, with its own condition, copies, paid and date.
 * Only plain set rows (a set collection, not a binder, custom list or reprint family) use this.
 */
export const supportsExtraOwned = (col: Collection): boolean => usesSetRarityChoice(col);

/** The rarity the row's own owned fields point to (setCode|rarity), owned or not. */
export function primaryPrintingId(card: Card): string {
  const v = setOwnedVariant(card);
  return canonicalPrintingId(v ? v.id : ownedPrintingOf(card) ?? ygoPrintingId(card.number, card.rarity));
}

const live = (e: ExtraOwned) => !e.deleted;

/** Extra rarities that are owned right now (tombstones left out). */
export function liveExtras(card: Card): ExtraOwned[] {
  return (card.extraOwned ?? []).filter(live);
}

export const extraIndex = (card: Card, printingId: string): number => (card.extraOwned ?? []).findIndex((e) => live(e) && samePrintingId(e.ownedPrinting, printingId));

/** Is this rarity of the row owned, as the primary rarity or as an extra one? */
export function rowOwnsRarity(card: Card, printingId: string): boolean {
  if (card.owned && samePrintingId(primaryPrintingId(card), printingId)) return true;
  return extraIndex(card, printingId) >= 0;
}

/** A card as it would look if it were owned as this extra entry, so the existing price / edition / rarity helpers apply. */
export function extraAsCard(card: Card, e: ExtraOwned): Card {
  const { extraOwned: _drop, ...rest } = card;
  const rar = e.ownedPrinting.split('|').slice(1).join('|');
  return {
    ...rest,
    owned: true,
    ownedPrinting: e.ownedPrinting,
    ownedEdition: e.ownedEdition,
    condition: e.condition,
    qty: e.qty,
    basis: e.basis,
    paid: e.paid,
    addedAt: e.addedAt,
    rarity: rar || card.rarity,
  };
}

/** The printing record behind an extra entry (for its price), from the row's printing list. */
export function extraPrinting(card: Card, e: ExtraOwned): CardPrinting | undefined {
  return (card.printings ?? []).find((p) => samePrintingId(p.id, e.ownedPrinting));
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Market value of one copy of an extra entry, same rules as the row (edition and printing aware). */
export function extraUnit(card: Card, col: Collection, e: ExtraOwned): number | null {
  return priceFor(extraAsCard(card, e), col);
}

/** The row with this printing in its printing list, so it can be priced. */
function withPrinting(card: Card, p: CardPrinting): Card {
  return (card.printings ?? []).some((q) => samePrintingId(q.id, p.id)) ? card : { ...card, printings: [...(card.printings ?? []), p] };
}

function newEntry(card: Card, col: Collection, printing: CardPrinting, ts: string): ExtraOwned {
  const entry: ExtraOwned = { ownedPrinting: printing.id, addedAt: ts, updatedAt: ts };
  const unit = extraUnit(withPrinting(card, printing), col, entry) ?? printing.price;
  if (unit != null) entry.basis = r2(unit);
  const ed = editionForPrinting({ ...extraAsCard(card, entry), ownedEdition: undefined }, col);
  if (ed === 'le') entry.ownedEdition = 'le';
  return entry;
}

function markPrimary(card: Card, col: Collection, printing: CardPrinting, ts: string): Card {
  const printings = [...(card.printings ?? []).filter((q) => q.id !== printing.id), printing];
  const next: Card = { ...card, owned: true, ownedPrinting: printing.id, ownedUpdatedAt: ts, number: printing.number || card.number, rarity: printing.rarity || card.rarity, set: printing.label || card.set, price: printing.price ?? card.price, printings };
  const marked = { ...next, ownedEdition: editionForPrinting(next, col) };
  const unit = extraUnit(marked, col, { ownedPrinting: printing.id, ownedEdition: marked.ownedEdition });
  return { ...marked, addedAt: card.addedAt ?? ts, basis: card.basis ?? (unit != null ? r2(unit) : undefined) };
}

/** The row with `printing` owned. Adds it as an extra rarity when the row is already owned as another rarity; a no-op if it is owned. */
export function addOwnedRarity(card: Card, col: Collection, printing: CardPrinting, ts: string): Card {
  if (rowOwnsRarity(card, printing.id)) return card;
  const dormant = !card.owned && (!!card.ownedUpdatedAt || !!card.ownedPrinting);
  if (!card.owned && !dormant) {
    // Never owned: the row's own fields take it, exactly as tapping a rarity chip did before.
    return markPrimary(card, col, printing, ts);
  }
  if (dormant && samePrintingId(primaryPrintingId(card), printing.id)) {
    // Unchecked earlier: re-check it, keeping its saved date and basis (same as the check box).
    return { ...card, owned: true, ownedUpdatedAt: ts, addedAt: card.addedAt ?? ts };
  }
  const list = [...(card.extraOwned ?? [])];
  const dead = list.findIndex((e) => e.deleted && samePrintingId(e.ownedPrinting, printing.id));
  const entry = newEntry(card, col, printing, ts);
  if (dead >= 0) list[dead] = entry; else list.push(entry);
  return { ...card, extraOwned: list };
}

/** One more copy of an owned rarity (primary or extra). New copies at today's market; basis grows the same way the copies picker does. */
export function addCopyOfRarity(card: Card, col: Collection, printingId: string, ts: string): Card {
  if (card.owned && samePrintingId(primaryPrintingId(card), printingId)) {
    const q = card.qty ?? 1;
    const u = priceFor(card, col) ?? 0;
    return { ...card, qty: q + 1, ownedUpdatedAt: ts, ...(card.basis != null ? { basis: r2(card.basis + u) } : {}) };
  }
  const i = extraIndex(card, printingId);
  if (i < 0) return card;
  const e = card.extraOwned![i];
  const u = extraUnit(card, col, e) ?? 0;
  const next: ExtraOwned = { ...e, qty: (e.qty ?? 1) + 1, updatedAt: ts, ...(e.basis != null ? { basis: r2(e.basis + u) } : {}) };
  return { ...card, extraOwned: card.extraOwned!.map((x, k) => (k === i ? next : x)) };
}

/** An extra rarity stops being owned (kept as a tombstone with a time so a sync does not revive it). */
export function removeExtraRarity(card: Card, printingId: string, ts: string): Card {
  const i = extraIndex(card, printingId);
  if (i < 0) return card;
  return { ...card, extraOwned: card.extraOwned!.map((x, k) => (k === i ? { ownedPrinting: x.ownedPrinting, updatedAt: ts, deleted: true } : x)) };
}

export interface ExtraPatch { condition?: ExtraOwned['condition']; qty?: number; paid?: number | null; edition?: OwnedEdition; addedAt?: string }

/** Edit one extra rarity's condition, copies, paid, edition or date. */
export function patchExtraRarity(card: Card, col: Collection, printingId: string, patch: ExtraPatch, ts: string): Card {
  const i = extraIndex(card, printingId);
  if (i < 0) return card;
  const e = card.extraOwned![i];
  const next: ExtraOwned = { ...e, updatedAt: ts };
  if ('condition' in patch) next.condition = patch.condition === 'NM' ? undefined : patch.condition;
  if ('qty' in patch) next.qty = patch.qty && patch.qty > 1 ? Math.floor(patch.qty) : undefined;
  if ('paid' in patch) next.paid = patch.paid != null && patch.paid >= 0 ? r2(patch.paid) : undefined;
  if ('edition' in patch && patch.edition) next.ownedEdition = patch.edition;
  if ('addedAt' in patch && patch.addedAt) next.addedAt = patch.addedAt;
  if (next.paid != null) next.basis = r2(next.paid * (next.qty ?? 1));
  else if ('paid' in patch || 'condition' in patch || 'edition' in patch) {
    const u = extraUnit(card, col, next);
    if (u != null) next.basis = r2(u * (next.qty ?? 1));
  } else if ('qty' in patch && e.basis != null) {
    const oq = e.qty ?? 1, nq = next.qty ?? 1;
    const u = extraUnit(card, col, next) ?? 0;
    next.basis = r2(nq >= oq ? e.basis + (nq - oq) * u : e.basis * (nq / oq));
  }
  return { ...card, extraOwned: card.extraOwned!.map((x, k) => (k === i ? next : x)) };
}

/** Put back the row exactly as it was (Undo). */
export const restoreCard = (card: Card, before: Card): Card => ({ ...before, id: card.id });

/** Rarities of this row's own set code that can be owned. */
export const rowVariants = (card: Card, extra: CardPrinting[] = []): CardPrinting[] => setRarityVariants(card, extra);

/** Merge two lists of extra rarities: per rarity, the one changed later wins (a removal is a tombstone with a time). */
export function mergeExtraOwned(a: ExtraOwned[] | undefined, b: ExtraOwned[] | undefined): ExtraOwned[] | undefined {
  if (!a?.length && !b?.length) return undefined;
  const m = new Map<string, ExtraOwned>();
  for (const e of [...(a ?? []), ...(b ?? [])]) {
    const k = canonicalPrintingId(e.ownedPrinting);
    const prev = m.get(k);
    if (!prev || (e.updatedAt ?? '') > (prev.updatedAt ?? '')) {
      // vc65: a "kept on purpose" mark survives a merge with a copy that does not know it (same rarity, both live).
      const keep = !e.deleted && !e.keepBoth && prev?.keepBoth && !prev.deleted ? { ...e, keepBoth: true } : e;
      m.set(k, keep);
    } else if (!prev.deleted && !prev.keepBoth && e.keepBoth && !e.deleted) m.set(k, { ...prev, keepBoth: true });
  }
  return [...m.values()];
}


/**
 * vc64 (Devin, Dec 25: "when I want to upgrade the version to a super rare cuz i pull it later, it still marks ... that I have the rare version"):
 * picking a rarity on a plain set row makes that rarity the one owned rarity of the row. The old rarity stops being owned
 * (it is not kept as an extra), and any other owned rarity of the row becomes a tombstone so a sync cannot revive it.
 * Added date, condition, copies and paid stay; an unpaid basis moves to the new rarity's market price.
 */
export function chooseOwnedRarity(card: Card, col: Collection, printing: CardPrinting, ts: string): Card {
  const extras = liveExtras(card);
  const primaryIsPicked = !!card.owned && samePrintingId(primaryPrintingId(card), printing.id);
  const others = extras.filter((e) => !samePrintingId(e.ownedPrinting, printing.id));
  // Already owned as exactly this rarity, and nothing else: nothing to change.
  if (primaryIsPicked && others.length === 0) return card;
  // Never owned (or unchecked with nothing else owned): the old first-mark / re-check behaviour.
  if (!card.owned && extras.length === 0) return addOwnedRarity(card, col, printing, ts);

  const pickedExtra = extras.find((e) => samePrintingId(e.ownedPrinting, printing.id));
  const printings = (card.printings ?? []).some((q) => samePrintingId(q.id, printing.id))
    ? card.printings
    : [...(card.printings ?? []), printing];
  const next: Card = {
    ...card,
    owned: true,
    ownedPrinting: printing.id,
    ownedUpdatedAt: ts,
    printings,
    // vc65: the stored rarity follows the owned printing.
    rarity: printing.rarity || card.rarity,
    addedAt: card.addedAt ?? pickedExtra?.addedAt ?? ts,
  };
  if (card.owned) {
    // Same copy, new rarity: keep its condition, copies, paid and edition.
  } else if (pickedExtra) {
    // The picked rarity was owned as an extra while the old primary was unchecked: carry that copy's details.
    if (pickedExtra.condition != null) next.condition = pickedExtra.condition; else delete next.condition;
    if (pickedExtra.qty != null) next.qty = pickedExtra.qty; else delete next.qty;
    if (pickedExtra.paid != null) next.paid = pickedExtra.paid; else delete next.paid;
    if (pickedExtra.ownedEdition != null) next.ownedEdition = pickedExtra.ownedEdition;
    if (pickedExtra.addedAt) next.addedAt = pickedExtra.addedAt;
  }
  if (next.paid != null) next.basis = r2(next.paid * (next.qty ?? 1));
  else {
    const b = freshBasis(next, col);
    if (b != null) next.basis = b;
    else if (printing.price != null) next.basis = r2(printing.price * (next.qty ?? 1));
    else if (!card.owned && pickedExtra?.basis != null) next.basis = pickedExtra.basis;
  }
  // Tombstone every other rarity of this set code, even ones this device never stored as extras: an older copy
  // (the vc63 bug kept the old rarity and added the new one as an extra) must not bring them back in a sync merge.
  const tombs = new Map<string, ExtraOwned>();
  const bury = (id: string) => { const k = canonicalPrintingId(id); if (!tombs.has(k)) tombs.set(k, { ownedPrinting: id, updatedAt: ts, deleted: true }); };
  for (const e of card.extraOwned ?? []) if (!e.deleted) bury(e.ownedPrinting);
  if (card.owned || card.ownedUpdatedAt) { const prev = primaryPrintingId(card); if (!samePrintingId(prev, printing.id)) bury(prev); }
  for (const v of setRarityVariants(card)) if (!samePrintingId(v.id, printing.id)) bury(v.id);
  bury(printing.id); // the picked rarity is owned as the primary now, never also as an extra
  const kept = (card.extraOwned ?? []).filter((e) => e.deleted && !tombs.has(canonicalPrintingId(e.ownedPrinting)));
  next.extraOwned = [...kept, ...tombs.values()];
  return next;
}

/** How many different rarities of this row are owned right now (the primary rarity plus live extras). */
export function ownedRarityCount(card: Card): number {
  const ids = new Set<string>();
  if (card.owned) ids.add(canonicalPrintingId(primaryPrintingId(card)));
  for (const e of liveExtras(card)) ids.add(canonicalPrintingId(e.ownedPrinting));
  return ids.size;
}

/** True when a live extra rarity was kept on purpose (Keep both, or an A-Z cleanup). */
export const keptBothOnPurpose = (card: Card): boolean => liveExtras(card).some((e) => e.keepBoth === true);

/**
 * vc65: a row left owning 2+ rarities by the old vc63 bug (the first rarity stayed owned and the new one was added as an extra),
 * with no Keep both chosen. These rows get the "tap the one you have" hint and "Keep only this one".
 */
export function isStuckMultiRarity(col: Collection, card: Card): boolean {
  return supportsExtraOwned(col) && ownedRarityCount(card) >= 2 && !keptBothOnPurpose(card);
}

/** Mark every live extra rarity as kept on purpose. */
export function markKeepBoth(card: Card): Card {
  if (!liveExtras(card).length) return card;
  return { ...card, extraOwned: (card.extraOwned ?? []).map((e) => (e.deleted || e.keepBoth ? e : { ...e, keepBoth: true })) };
}

const titleCase = (s: string) => s.replace(/\b\w/g, (m) => m.toUpperCase());

/**
 * vc65 nit: the stored rarity field follows the owned printing on a plain set row (a switch used to leave "Rare" behind while
 * the owned printing was Super Rare). Only owned rows with a saved setCode|rarity mark of their own set code change.
 */
export function syncRowRarity(card: Card, col: Collection): Card {
  if (!supportsExtraOwned(col) || !card.owned || !card.ownedPrinting) return card;
  const i = card.ownedPrinting.indexOf('|');
  if (i < 0) return card;
  if (card.ownedPrinting.slice(0, i).trim().toUpperCase() !== (card.number || '').trim().toUpperCase()) return card;
  const rar = card.ownedPrinting.slice(i + 1).trim();
  if (!rar) return card;
  const listed = (card.printings ?? []).find((p) => samePrintingId(p.id, card.ownedPrinting))?.rarity;
  const want = listed || titleCase(rar);
  if ((card.rarity || '').trim().toLowerCase() === want.toLowerCase()) return card;
  // Same rarity under another spelling (an alias): leave the stored spelling alone.
  if ((card.rarity || '').trim() && canonicalPrintingId(ygoPrintingId(card.number, card.rarity || '')) === canonicalPrintingId(card.ownedPrinting)) return card;
  return { ...card, rarity: want };
}

/** Load / sync repair for the stored rarity. Idempotent: a second pass changes nothing. */
export function repairRowRarities<T extends { collections: Collection[] }>(data: T): T {
  let changed = false;
  const collections = data.collections.map((c) => {
    if (!supportsExtraOwned(c)) return c;
    let any = false;
    const cards = c.cards.map((card) => {
      const next = syncRowRarity(card, c);
      if (next !== card) any = true;
      return next;
    });
    if (!any) return c;
    changed = true;
    return { ...c, cards };
  });
  return changed ? { ...data, collections } : data;
}
