import { rowAnyOwned, type AppData, type Card, type CardPrinting, type Collection, type OwnedEdition } from './types';
import { isLimitedEditionPrinting, migrateLimitedEditionMarks } from './limited-edition';
import { familyForCollection, numberMatchesSpec, type ReprintFamily } from './reprint-editions';
import { canonicalRarity, samePrintingId } from './rarity';
import { rowKey } from './row-identity';

/** Re-export is awkward if money lives in stats — keep a local formatter to avoid a cycle. */
function money(n: number | null | undefined): string {
  return n == null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export function pricedPrintings(printings: CardPrinting[] | undefined): CardPrinting[] {
  return (printings ?? []).filter((p) => p.price != null && Number.isFinite(p.price) && p.price > 0);
}

export function pricedFirstEdition(printings: CardPrinting[] | undefined): CardPrinting[] {
  return (printings ?? []).filter((p) => p.price1st != null && Number.isFinite(p.price1st) && p.price1st > 0);
}

export function pricedLimitedEdition(printings: CardPrinting[] | undefined): CardPrinting[] {
  return (printings ?? []).filter((p) => p.priceLe != null && Number.isFinite(p.priceLe) && p.priceLe > 0);
}

function limitedPrice(p: CardPrinting | undefined): number | null {
  if (!p) return null;
  if (p.priceLe != null && p.priceLe > 0) return p.priceLe;
  // Older snapshots stored the Limited market in `price`.
  if (isLimitedEditionPrinting(p) && p.price != null && p.price > 0) return p.price;
  return null;
}

/** Owned edition mark. Missing + owned means Unlimited. */
export function ownedEditionOf(card: Card): OwnedEdition | undefined {
  if (!card.owned) return undefined;
  if (card.ownedEdition === '1st') return '1st';
  if (card.ownedEdition === 'le') return 'le';
  return 'unl';
}

export function ygoPrintingId(setCode: string, rarity: string): string {
  return `${setCode.toUpperCase()}|${canonicalRarity(setCode, rarity).toLowerCase()}`;
}

/** Infer the owned printing from a saved id, the card number (MRL / SRL-EN / PSV-000), or a matching YGO printing. */
export function defaultPrintingId(card: Card, family?: ReprintFamily): string | undefined {
  if (card.ownedPrinting) {
    if (!card.printings?.length) return card.ownedPrinting;
    const same = card.printings.find((p) => p.id === card.ownedPrinting) ?? card.printings.find((p) => samePrintingId(p.id, card.ownedPrinting));
    if (same) return same.id;
    // A saved setCode|rarity mark stays that printing even if the rebuilt list does not have it yet.
    if (card.ownedPrinting.includes('|')) return card.ownedPrinting;
  }
  if (family) {
    const number = card.number.toUpperCase();
    const hit = family.printings.find((spec) => {
      const re = spec.region
        ? new RegExp(`^${spec.code}-${spec.region}\\d+$`, 'i')
        : new RegExp(`^${spec.code}-\\d+$`, 'i');
      return re.test(number);
    });
    if (hit) return hit.id;
    if (card.owned) return family.printings[0]?.id;
    return undefined;
  }
  if (card.printings?.length) {
    const num = card.number.toUpperCase();
    const rar = canonicalRarity(card.number, card.rarity).toLowerCase();
    const exact = card.printings.find((p) => p.number.toUpperCase() === num && canonicalRarity(p.number, p.rarity).toLowerCase() === rar)
      ?? card.printings.find((p) => p.number.toUpperCase() === num)
      ?? card.printings.find((p) => p.id === ygoPrintingId(card.number, card.rarity));
    if (exact) return exact.id;
  }
  return undefined;
}

export function familyOf(col?: { name?: string; setCode?: string }): ReprintFamily | undefined {
  return col ? familyForCollection(col) : undefined;
}

type ColRef = { name: string; setCode?: string; kind?: Collection['kind'] };

/** Which printing a tick refers to. Existing ticks with no field are inferred from the number, else the family's first (oldest) printing. */
export function ownedPrintingOf(card: Card, col?: ColRef): string | undefined {
  if (!card.owned) return undefined;
  const family = familyOf(col);
  if (!family && col?.kind === 'set' && !usesNamePrintings(col as Collection)) {
    const v = setOwnedVariant(card);
    if (v) return v.id;
  }
  return defaultPrintingId(card, family);
}

export function printingOn(card: Card, id: string | undefined): CardPrinting | undefined {
  if (!id) return undefined;
  return card.printings?.find((p) => p.id === id) ?? card.printings?.find((p) => samePrintingId(p.id, id));
}

/** True when 1st Ed is marked but tcgcsv has no 1st Edition price (totals may fall back to Unlimited). */
export function missingFirstEditionPrice(card: Card, col?: ColRef): boolean {
  if (ownedEditionOf(card) !== '1st') return false;
  const p = printingOn(card, ownedPrintingOf(card, col));
  return !(p?.price1st != null && p.price1st > 0);
}

/**
 * Owned: that printing's Unlimited price, or its 1st Edition price when marked and listed.
 * If 1st Ed is marked but has no 1st price, falls back to Unlimited (never invents a 1st price).
 * Unowned: cheapest Unlimited printing, else the card's listed price.
 */
export function priceFor(card: Card, col?: ColRef): number | null {
  const ownedId = ownedPrintingOf(card, col);
  if (card.owned) {
    const p = ownedId ? printingOn(card, ownedId) : undefined;
    if (ownedEditionOf(card) === '1st' && p?.price1st != null && p.price1st > 0) return p.price1st;
    if (ownedEditionOf(card) === 'le') {
      const le = limitedPrice(p);
      if (le != null) return le;
    }
    if (p) return p.price ?? limitedPrice(p) ?? null;
    return card.price ?? null;
  }
  const priced = pricedPrintings(card.printings);
  if (priced.length) return Math.min(...priced.map((p) => p.price!));
  return card.price ?? null;
}

/** Price shown on an owned row: blank when 1st Ed is marked but has no 1st Edition price. */
export function displayOwnedPrice(card: Card, col?: ColRef): number | null {
  if (missingFirstEditionPrice(card, col)) return null;
  return priceFor(card, col);
}

export function rarityFor(card: Card, col?: ColRef): string {
  const p = printingOn(card, ownedPrintingOf(card, col));
  return p?.rarity || card.rarity;
}

export function numberFor(card: Card, col?: ColRef): string {
  const p = printingOn(card, ownedPrintingOf(card, col));
  return p?.number || card.number;
}

export interface CompletionCost {
  low: number;
  high: number;
  missing: number;
  ranged: boolean;
  /** True when at least one missing card's high end used a 1st Edition price. */
  includesFirstEdition: boolean;
}

/**
 * Cost to finish the missing cards.
 * Low = cheapest Unlimited printing of each card.
 * High = the priciest figure across all printings and editions (Unlimited and 1st Ed where listed).
 * Printings with no price are left out of both ends. Cards with no Unlimited price increment `missing`.
 */
export function completionCost(cards: Card[]): CompletionCost {
  let low = 0, high = 0, missing = 0, ranged = false, includesFirstEdition = false;
  for (const c of cards) {
    if (rowAnyOwned(c)) continue;
    const unl = pricedPrintings(c.printings).map((p) => p.price!);
    const first = pricedFirstEdition(c.printings).map((p) => p.price1st!);
    const limited = pricedLimitedEdition(c.printings).map((p) => p.priceLe!);
    if (unl.length) {
      const mn = Math.min(...unl);
      const mxUnl = Math.max(...unl);
      const mxFirst = first.length ? Math.max(...first) : 0;
      const mxLe = limited.length ? Math.max(...limited) : 0;
      const mx = Math.max(mxUnl, mxFirst, mxLe);
      low += mn;
      high += mx;
      if (mx !== mn) ranged = true;
      if (mxFirst > mxUnl && mxFirst >= mxLe) includesFirstEdition = true;
    } else if (limited.length) {
      const mn = Math.min(...limited);
      const mx = Math.max(...limited);
      low += mn;
      high += mx;
      if (mx !== mn) ranged = true;
    } else if (c.price != null && c.price > 0) {
      const mxFirst = first.length ? Math.max(...first) : 0;
      const mx = Math.max(c.price, mxFirst);
      low += c.price;
      high += mx;
      if (mx !== c.price) ranged = true;
      if (mxFirst > c.price) includesFirstEdition = true;
    } else if (first.length) {
      missing++;
      high += Math.max(...first);
      includesFirstEdition = true;
      ranged = true;
    } else {
      missing++;
    }
  }
  return { low, high, missing, ranged: ranged && low !== high, includesFirstEdition: includesFirstEdition && low !== high };
}

export function missingPriceNote(missing: number): string | undefined {
  if (missing <= 0) return undefined;
  return `${missing} card${missing === 1 ? '' : 's'} with no price not included`;
}

export function formatCostToComplete(cc: CompletionCost, verb = 'to complete'): { text: string; note?: string } {
  const bits = [
    missingPriceNote(cc.missing),
    cc.includesFirstEdition && cc.ranged ? 'high end includes 1st Edition' : undefined,
  ].filter(Boolean) as string[];
  const note = bits.length ? bits.join(' · ') : undefined;
  if (cc.low === 0 && cc.high === 0) {
    return { text: cc.missing ? 'Prices unknown' : money(0), note };
  }
  if (cc.ranged) return { text: `${money(cc.low)} to ${money(cc.high)} ${verb}`, note };
  return { text: `${money(cc.low)} ${verb}`, note };
}

/** Row price: owned printing (blank if 1st Ed is marked with no 1st price), or a low–high span for unowned cards. */
export function formatCardPrice(card: Card, col?: ColRef): string {
  if (card.owned) return money(displayOwnedPrice(card, col));
  const cc = completionCost([card]);
  if (cc.ranged) return `${money(cc.low)}–${money(cc.high)}`;
  return money(priceFor(card, col));
}

/**
 * Price shown on a Personal Binder card. Personal Binder cards are owned copies, so show the card's market
 * price (the owned printing's price, else the price saved on the card) instead of leaving it blank when the
 * card is marked 1st Edition but no 1st Edition price is listed.
 */
export function formatBinderCardPrice(card: Card, col?: ColRef): string {
  const shown = formatCardPrice(card, col);
  if (/\d/.test(shown)) return shown;
  const fallback = priceFor(card, col) ?? card.price ?? null;
  return fallback == null ? shown : money(fallback);
}

export function printingsSignature(cards: Card[]): string {
  return cards.map((c) => (c.printings ?? []).map((p) => `${p.id}:${p.price ?? ''}:${p.price1st ?? ''}:${p.priceLe ?? ''}`).join(',')).join(';');
}

/** Drop rebuildable printing lists so backups, sync, and localStorage stay small. Keeps ownedPrinting. */
export function stripPrintings(data: AppData): AppData {
  return {
    ...data,
    collections: data.collections.map((c) => ({
      ...c,
      cards: c.cards.map((card) => {
        if (!card.printings) return card;
        const { printings: _drop, ...rest } = card;
        return rest;
      }),
    })),
  };
}

export function usesNamePrintings(col: Collection): boolean {
  if (familyForCollection(col)) return false;
  return col.kind === 'binder' || col.kind === 'custom';
}

export { money };

export function sortByPriceAsc<T extends { price: number | null; priceLe?: number | null }>(rows: T[]): T[] {
  const rank = (p: T) => {
    const n = (p.price != null && p.price > 0 ? p.price : null) ?? (p.priceLe != null && p.priceLe > 0 ? p.priceLe : null);
    return n != null ? n : Number.POSITIVE_INFINITY;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

/** Printing id to store on a tick when the user picks this set printing, or undefined if this collection does not use it. */
export function markIdForPrinting(col: Collection, p: { setCode: string; rarity: string }): string | undefined {
  const family = familyForCollection(col);
  if (family) return family.printings.find((spec) => numberMatchesSpec(p.setCode, spec))?.id;
  if (usesNamePrintings(col)) return ygoPrintingId(p.setCode, p.rarity);
  return undefined;
}

export function hitOwnsPrinting(card: Card, col: Collection, p: { setCode: string; rarity: string }): boolean {
  if (!card.owned) return false;
  const id = ownedPrintingOf(card, col);
  const mark = markIdForPrinting(col, p);
  if (id && mark) return id === mark;
  return card.number.toUpperCase() === p.setCode.toUpperCase() && canonicalRarity(card.number, card.rarity).toLowerCase() === canonicalRarity(p.setCode, p.rarity).toLowerCase();
}

/** Low end only. Used where the high end (priciest printing of everything) is not useful: A-Z / binders and the dashboard. */
export function lowOnly(cc: CompletionCost): CompletionCost {
  return { ...cc, high: cc.low, ranged: false, includesFirstEdition: false };
}

/** "Prices as of Dec 6, 2026" for the bundled snapshot date. */
export function pricesAsOfText(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `Prices as of ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} (TCGplayer market via tcgcsv)`;
}

/** Label for the printing you own, e.g. "SR01-EN000 · Ultra Rare · 1st Ed". */
export function ownedPrintingLabel(card: Card, col?: ColRef): string {
  const num = numberFor(card, col);
  const rar = rarityFor(card, col);
  const parts = [num, rar].filter(Boolean);
  if (ownedEditionOf(card) === '1st') parts.push('1st Ed');
  if (ownedEditionOf(card) === 'le') parts.push('Limited Edition');
  return parts.join(' · ');
}

/** If an owned binder card has a stored number but no ownedPrinting, infer one so display and sync keep it. */
export function backfillOwnedPrinting(card: Card): Card {
  if (!card.owned || card.ownedPrinting || !card.number) return card;
  return { ...card, ownedPrinting: ygoPrintingId(card.number, card.rarity || '') };
}

export function backfillCollectionPrintings<T extends { collections: Collection[] }>(data: T): T {
  let changed = false;
  const collections = data.collections.map((c) => {
    if (!usesNamePrintings(c)) return c;
    let any = false;
    const cards = c.cards.map((card) => {
      const next = backfillOwnedPrinting(card);
      if (next !== card) any = true;
      return next;
    });
    if (!any) return c;
    changed = true;
    return { ...c, cards };
  });
  const next = changed ? { ...data, collections } : data;
  return migrateSetRarityMarks(migrateLimitedEditionMarks(next));
}

/**
 * Printings that share this row's own set code but differ in rarity (MZMU-EN020 Collector's Rare and Super Rare).
 * Only for plain set collections: binders / custom lists use the printing picker, reprint families use their edition chips.
 */
export function usesSetRarityChoice(col: Collection): boolean {
  return col.kind === 'set' && !usesNamePrintings(col) && !familyForCollection(col);
}

const rarityKeyOf = (number: string, rarity: string) => canonicalRarity(number, rarity).toLowerCase();

/**
 * The row's own-code printings, one per rarity, in list order (plus `extra`, printings of this code known from another list). The row's own rarity and a saved setCode|rarity mark are
 * always included (from the stored number + rarity when the printing list is not loaded), so a mark never disappears.
 */
export function setRarityVariants(card: Card, extra: CardPrinting[] = []): CardPrinting[] {
  const num = (card.number || '').toUpperCase();
  if (!num) return [];
  const out: CardPrinting[] = [];
  const seen = new Set<string>();
  const add = (p: CardPrinting) => {
    const k = rarityKeyOf(p.number, p.rarity);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(p);
  };
  for (const p of card.printings ?? []) if ((p.number || '').toUpperCase() === num) add(p);
  if (card.rarity) add({ id: ygoPrintingId(num, card.rarity), label: card.set ?? '', number: card.number, rarity: canonicalRarity(num, card.rarity), price: card.price ?? null });
  const saved = (card.ownedPrinting ?? '').trim();
  const i = saved.indexOf('|');
  if (i > 0 && saved.slice(0, i).toUpperCase() === num) {
    const rar = saved.slice(i + 1);
    add({ id: ygoPrintingId(num, rar), label: card.set ?? '', number: card.number, rarity: canonicalRarity(num, rar), price: null });
  }
  // Printings known from elsewhere (the card page's list), for a row whose own list is not loaded yet.
  for (const p of extra) if ((p.number || '').toUpperCase() === num) add(p);
  return out;
}

/** The ownedPrinting saved before 1.0.5.3 on a plain set row (none, or the bare set code) — the old key. */
function isLegacySetMark(card: Card): boolean {
  const id = (card.ownedPrinting ?? '').trim();
  if (!id) return true;
  return !id.includes('|') && id.toUpperCase() === (card.number || '').toUpperCase();
}

/**
 * Which own-code printing a tick on a plain set row points to.
 * A saved setCode|rarity mark wins. An old mark (none or bare set code) points to the rarity stored on the row,
 * which is what the row showed before, unless that rarity is no longer one of the row's printings and there is only one.
 */
export function setOwnedVariant(card: Card, variants: CardPrinting[] = setRarityVariants(card)): CardPrinting | undefined {
  if (!variants.length) return undefined;
  const num = (card.number || '').toUpperCase();
  if (!isLegacySetMark(card)) {
    const saved = variants.find((p) => samePrintingId(p.id, card.ownedPrinting));
    if (saved) return saved;
  }
  const rowRar = rarityKeyOf(num, card.rarity || '');
  return variants.find((p) => rarityKeyOf(p.number, p.rarity) === rowRar) ?? variants[0];
}

/**
 * Old marks on plain set rows become setCode|rarity, pointing at the rarity they pointed to before.
 * Owned and unowned (previously ticked) rows alike; nothing else on the card changes, and no timestamp moves.
 */
export function migrateSetRarityMarks<T extends { collections: Collection[] }>(data: T): T {
  let changed = false;
  const collections = data.collections.map((c) => {
    if (!usesSetRarityChoice(c)) return c;
    let any = false;
    const cards = c.cards.map((card) => {
      if (!(card.owned || card.ownedUpdatedAt) || !card.number || !isLegacySetMark(card)) return card;
      const next = ygoPrintingId(card.number, card.rarity || '');
      if (!next.split('|')[1]) return card;
      any = true;
      return { ...card, ownedPrinting: next };
    });
    if (!any) return c;
    changed = true;
    return { ...c, cards };
  });
  return changed ? { ...data, collections } : data;
}

/** Card page "I have this": may this collection's row for the card be marked as printing p? */
export function canMarkPrintingOn(col: Collection, card: Card, p: { setCode: string; rarity: string }): boolean {
  if (familyForCollection(col) || usesNamePrintings(col)) return markIdForPrinting(col, p) != null;
  if (!usesSetRarityChoice(col)) return false;
  return !!card.number && card.number.toUpperCase() === p.setCode.toUpperCase();
}

/** True when the collection's row is owned as exactly this printing (set code + rarity). */
export function rowOwnsPrinting(col: Collection, card: Card, p: { setCode: string; rarity: string }): boolean {
  if (familyForCollection(col) || usesNamePrintings(col)) return card.owned && hitOwnsPrinting(card, col, p);
  if (!usesSetRarityChoice(col)) return false;
  if (card.number.toUpperCase() !== p.setCode.toUpperCase()) return false;
  // Another owned rarity of this set code (1.0.5.8).
  if ((card.extraOwned ?? []).some((e) => !e.deleted && rarityKeyOf(p.setCode, e.ownedPrinting.split('|').slice(1).join('|')) === rarityKeyOf(p.setCode, p.rarity))) return true;
  if (!card.owned) return false;
  const v = setOwnedVariant(card);
  const ownedRar = v ? rarityKeyOf(v.number, v.rarity) : rarityKeyOf(card.number, card.rarity || '');
  return ownedRar === rarityKeyOf(p.setCode, p.rarity);
}

/** Mark this collection's row as printing p. Plain set rows store setCode|rarity and that printing, so its price follows. */
export function markActionFor(col: Collection, card: Card, p: { id?: string; setName: string; setCode: string; rarity: string; price: number | null; price1st?: number | null; priceLe?: number | null }) {
  if (usesSetRarityChoice(col)) {
    const id = ygoPrintingId(p.setCode, p.rarity);
    const printing: CardPrinting = { id, label: p.setName, number: p.setCode, rarity: p.rarity, price: p.price, price1st: p.price1st ?? null, priceLe: p.priceLe ?? null };
    return { type: 'setOwnedPrinting' as const, collectionId: col.id, cardId: card.id, rowKey: rowKey(card), printingId: id, printing, addRarity: true };
  }
  return { type: 'setOwnedPrinting' as const, collectionId: col.id, cardId: card.id, rowKey: rowKey(card), printingId: markIdForPrinting(col, p)! };
}

