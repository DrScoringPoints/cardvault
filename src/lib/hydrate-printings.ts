import type { Card, CardPrinting, Collection } from './types';
import { applyFamilyPrintings, familyForCollection } from './reprint-editions';
import { canonicalRarity, samePrintingId } from './rarity';
import { printingsSignature, usesNamePrintings, ygoPrintingId } from './printings';
import { getPriceIndex, getTcgcsvGroup, priceIndexNow, snapshotPrice, type PriceIndex, type TcgcsvPrinting } from './tcgcsv';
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

export function applySetGroupPrintings(cards: Card[], idx: PriceIndex | null, setName: string, opts: { sameCodeRarities?: boolean } = {}): Card[] {
  return cards.map((c) => {
    const existing = c.printings?.length
      ? [...c.printings]
      : [{ id: ygoPrintingId(c.number, c.rarity) || 'set', label: c.set || setName, number: c.number, rarity: c.rarity, price: c.price }];
    if (!opts.sameCodeRarities && c.ownedPrinting && c.ownedPrinting.includes('|') && !existing.some((p) => samePrintingId(p.id, c.ownedPrinting!))) {
      const bar = c.ownedPrinting.indexOf('|');
      const oNum = c.ownedPrinting.slice(0, bar).trim();
      const oRar = c.ownedPrinting.slice(bar + 1).trim();
      const oHit = idx ? snapshotPrice(idx, oNum || c.number, oRar || c.rarity) : undefined;
      existing.push({ id: c.ownedPrinting, label: c.set || setName, number: oNum || c.number, rarity: oHit?.rarity || oRar || c.rarity, price: oHit?.price ?? c.price });
    }
    let printings = existing.map((p) => mergeTcgcsvPrinting(p, idx ? snapshotPrice(idx, p.number || c.number, p.rarity || c.rarity) : undefined));
    if (opts.sameCodeRarities && idx && c.number) printings = addSameCodeRarities(printings, idx, c, setName);
    const hit = idx ? snapshotPrice(idx, c.number, c.rarity) : undefined;
    return { ...c, price: hit?.price ?? c.price, printings };
  });
}

/**
 * Plain set rows: add every other rarity the snapshot lists for this exact set code (MZMU-EN020 Super Rare next to
 * Collector's Rare), so each rarity is its own printing with its own price. Existing entries keep their place.
 */
function addSameCodeRarities(printings: CardPrinting[], idx: PriceIndex, c: Card, setName: string): CardPrinting[] {
  const num = c.number.toUpperCase();
  const out = [...printings];
  for (const row of idx.get(num) ?? []) {
    if (row.number.toUpperCase() !== num) continue;
    const rarity = canonicalRarity(num, row.rarity);
    if (!rarity) continue;
    const id = ygoPrintingId(num, rarity);
    if (out.some((p) => samePrintingId(p.id, id))) continue;
    out.push({ id, label: c.set || setName, number: row.number, rarity, price: row.price ?? null, price1st: row.price1st ?? null, priceLe: row.priceLe ?? null });
  }
  return out;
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
    const cards = applySetGroupPrintings(col.cards, idx, col.name, { sameCodeRarities: true });
    return printingsSignature(cards) === printingsSignature(col.cards) ? null : cards;
  }
  return null;
}

export function needsPrintingHydration(col: Collection): boolean {
  if (!col.cards.length) return false;
  if (col.cards.some((c) => !c.printings || c.printings.some((p) => p.price1st === undefined || p.priceLe === undefined))) return true;
  // Plain set rows saved before 1.0.5.3 list only one rarity per set code; re-hydrate once the snapshot is in memory
  // if it lists another rarity for that code. Before the snapshot loads, hydrate so it gets loaded.
  if (col.kind === 'set' && !familyForCollection(col)) {
    const idx = priceIndexNow();
    if (!idx) return true;
    return col.cards.some((c) => missingSameCodeRarity(c, idx));
  }
  return false;
}

function missingSameCodeRarity(c: Card, idx: PriceIndex): boolean {
  if (!c.number) return false;
  const num = c.number.toUpperCase();
  const have = c.printings ?? [];
  return (idx.get(num) ?? []).some((row) => row.number.toUpperCase() === num && !have.some((p) => samePrintingId(p.id, ygoPrintingId(num, row.rarity))));
}
