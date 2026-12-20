/**
 * vc57 (Devin: "put the extended art printing on the app ... it will show the actual extended art" and
 * "it should count as an additional alternative printing"): real Extended Art scans from TCGplayer's product
 * images (mapped offline from tcgcsv by scripts/refresh-extended-art-images.mjs into src/data/extended-art-images.json).
 * Lookups are by set number + the rarity label the app shows, or by the row name "<card> (extended art)".
 */
import data from '../data/extended-art-images.json';

interface ExtArtData {
  fetchedAt: string;
  images: Record<string, number>;
  arts: Array<{ code: string; name: string; productId: number }>;
}
const DATA = data as ExtArtData;

export const EXT_ART_FETCHED_AT = DATA.fetchedAt;

const codeKey = (code: string | undefined) => (code ?? '').trim().toUpperCase().replace(/-EN(?=\d)/, '-');
const rarKey = (r: string | undefined) => (r ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
export const extArtKey = (code: string | undefined, rarity: string | undefined) => codeKey(code) + '|' + rarKey(rarity);

const fold = (s: string | undefined) => (s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Row names like "Crimson Dragon Quetzalcoatl (extended art)" mark the extended-art printing of that set number. */
export const isExtendedArtName = (name: string | undefined) => /\(\s*extended art\s*\)\s*$/i.test(name ?? '');
const isExtendedRarity = (r: string | undefined) => /\(\s*extended art\s*\)\s*$/i.test(r ?? '');

const byCode = new Map<string, Array<{ code: string; name: string; productId: number }>>();
for (const a of DATA.arts) {
  const k = codeKey(a.code);
  byCode.set(k, [...(byCode.get(k) ?? []), a]);
}

export function extendedArtImageUrl(productId: number, small = false): string {
  return 'https://tcgplayer-cdn.tcgplayer.com/product/' + productId + (small ? '_200w.jpg' : '_400w.jpg');
}

/** TCGplayer product id of the extended-art scan for this exact printing, or null. */
export function extendedArtProductFor(setCode: string | undefined, rarity: string | undefined): number | null {
  if (!setCode) return null;
  return DATA.images[extArtKey(setCode, rarity)] ?? null;
}

/**
 * Extended-art scan for a collection row / owned entry (trunk tile, binder pocket, Top 25, Trophy Case).
 * Uses the exact number + rarity first; a row named "<card> (extended art)" whose rarity is the plain
 * "Ultra Rare" falls back to that set number's extended-art scan (only when the name matches that card).
 */
export function extendedArtProductForRow(row: { name?: string; number?: string; rarity?: string; ownedPrinting?: string }): number | null {
  const exact = extendedArtProductFor(row.number, row.rarity);
  if (exact) return exact;
  // An owned row saved as the Extended Art printing keeps its plain rarity text; its ownedPrinting id names the variant.
  if (row.ownedPrinting && /extended art/i.test(row.ownedPrinting) && (!row.rarity || rarKey(row.rarity) === rarKey(row.ownedPrinting.split('|').slice(1).join('|')).replace(/\s*\(extended art\)$/, ''))) {
    const i = row.ownedPrinting.indexOf('|');
    if (i > 0) {
      const hit = extendedArtProductFor(row.ownedPrinting.slice(0, i), row.ownedPrinting.slice(i + 1));
      if (hit) return hit;
    }
  }
  if (!isExtendedArtName(row.name) || !row.number) return null;
  if (isExtendedRarity(row.rarity)) return null;
  const list = byCode.get(codeKey(row.number)) ?? [];
  const base = fold((row.name ?? '').replace(/\(\s*extended art\s*\)\s*$/i, ''));
  const hit = list.find((a) => fold(a.name) === base) ?? (list.length === 1 && !base ? list[0] : undefined);
  return hit?.productId ?? null;
}

export interface ExtendedArtwork {
  /** Stable negative index used by the Artworks strip (YGOPRODeck artworks are 0..n-1). */
  code: string;
  productId: number;
  url: string;
  thumb: string;
}

/** The unique extended-art scans among this card's printings (one per set number), in set-code order. */
export function extendedArtworksFor(printings: ReadonlyArray<{ setCode: string; rarity: string }>, cardName?: string): ExtendedArtwork[] {
  const seen = new Map<string, ExtendedArtwork>();
  const base = fold(cardName);
  for (const p of printings) {
    const id = extendedArtProductFor(p.setCode, p.rarity);
    if (!id) continue;
    const k = codeKey(p.setCode);
    if (seen.has(k)) continue;
    const scan = (byCode.get(k) ?? []).find((a) => !base || fold(a.name) === base) ?? (byCode.get(k) ?? [])[0];
    const productId = scan?.productId ?? id;
    seen.set(k, { code: p.setCode, productId, url: extendedArtImageUrl(productId), thumb: extendedArtImageUrl(productId, true) });
  }
  return [...seen.values()];
}

/** Which extended artwork (if any) a selected printing shows. */
export function extendedArtworkForPrinting(arts: readonly ExtendedArtwork[], setCode: string | undefined, rarity: string | undefined): ExtendedArtwork | null {
  if (!setCode || !extendedArtProductFor(setCode, rarity)) return null;
  const k = codeKey(setCode);
  return arts.find((a) => codeKey(a.code) === k) ?? null;
}

/** Number of mapped Extended Art printings (tests / diagnostics). */
export const extendedArtPrintingCount = () => Object.keys(DATA.images).length;
