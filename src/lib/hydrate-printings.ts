import type { Card, CardPrinting, Collection } from './types';
import { applyFamilyPrintings, familyForCollection } from './reprint-editions';
import { canonicalRarity } from './rarity';
import { printingsSignature, usesNamePrintings, ygoPrintingId } from './printings';
import { getPriceIndex, getTcgcsvGroup, snapshotPrice, type PriceIndex, type TcgcsvPrinting } from './tcgcsv';
import { isTcgPrinting, type CardInfo } from './ygo';

export function cardPrintingsFromYgo(info: CardInfo, tcgNames?: Set<string>): CardPrinting[] {
  const out: CardPrinting[] = [];
  const seen = new Set<string>();
  for (const p of info.printings) {
    if (!isTcgPrinting(p, tcgNames)) continue;
    const id = ygoPrintingId(p.setCode, p.rarity);
    if (seen.has(id)) {
      const prev = out.find((x) => x.id === id);
      if (prev && prev.price == null && p.price != null) prev.price = p.price;
      continue;
    }
    seen.add(id);
    out.push({ id, label: p.setName, number: p.setCode, rarity: canonicalRarity(p.setCode, p.rarity), price: p.price, price1st: p.price1st ?? null, priceLe: p.priceLe ?? null });
  }
  return out;
}

/** Snapshot prices for this exact number + rarity. No match keeps the listed price; 1st Ed only where the snapshot lists one. */
export function mergeTcgcsvPrinting(p: CardPrinting, hit?: TcgcsvPrinting): CardPrinting {
  if (!hit) return { ...p, price1st: p.price1st ?? null, priceLe: p.priceLe ?? null };
  return {
    ...p,
    price: hit.price ?? p.price,
    price1st: hit.price1st ?? null,
    priceLe: hit.priceLe ?? null,
    rarity: canonicalRarity(p.number || hit.number, p.rarity) || hit.rarity,
    number: p.number || hit.number,
  };
}

export function applyYgoPrintings(cards: Card[], infos: Map<string, CardInfo | null>, tcgNames?: Set<string>): Card[] {
  return cards.map((c) => {
    const info = infos.get(c.name.toLowerCase());
    if (!info) return c;
    return { ...c, printings: cardPrintingsFromYgo(info, tcgNames) };
  });
}

export function applySetGroupPrintings(cards: Card[], idx: PriceIndex | null, setName: string): Card[] {
  return cards.map((c) => {
    const existing = c.printings?.length
      ? c.printings
      : [{ id: ygoPrintingId(c.number, c.rarity) || 'set', label: c.set || setName, number: c.number, rarity: c.rarity, price: c.price }];
    const printings = existing.map((p) => mergeTcgcsvPrinting(p, idx ? snapshotPrice(idx, p.number || c.number, p.rarity || c.rarity) : undefined));
    const hit = idx ? snapshotPrice(idx, c.number, c.rarity) : undefined;
    return { ...c, price: hit?.price ?? c.price, printings };
  });
}

export async function hydrateCollectionPrintings(col: Collection): Promise<Card[] | null> {
  const family = familyForCollection(col);
  if (family && col.cards.length) {
    const maps = await Promise.all(family.printings.map((spec) => getTcgcsvGroup(spec)));
    const byId = new Map(family.printings.map((spec, i) => [spec.id, maps[i]]));
    const cards = applyFamilyPrintings(col.cards, family, byId);
    return printingsSignature(cards) === printingsSignature(col.cards) ? null : cards;
  }
  if (usesNamePrintings(col) && col.cards.length) {
    // Use the tcgcsv snapshot on the listed number + rarity. A bulk YGOPRODeck walk after a
    // real import was thousands of serial requests; the card page still loads printings on open.
    const cards = applySetGroupPrintings(col.cards, await getPriceIndex(), col.name);
    return printingsSignature(cards) === printingsSignature(col.cards) ? null : cards;
  }
  if (col.kind === 'set' && col.cards.length) {
    const idx = await getPriceIndex();
    if (!idx) return null;
    const cards = applySetGroupPrintings(col.cards, idx, col.name);
    return printingsSignature(cards) === printingsSignature(col.cards) ? null : cards;
  }
  return null;
}

export function needsPrintingHydration(col: Collection): boolean {
  if (!col.cards.length) return false;
  return col.cards.some((c) => !c.printings || c.printings.some((p) => p.price1st === undefined || p.priceLe === undefined));
}
