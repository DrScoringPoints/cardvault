/**
 * vc61: official TCGplayer scans for Battles of Legend: Glorious Gallery (BLGG) printings,
 * replacements for YGOPRODeck images that are replica cards, extra BLGG alternate arts,
 * and official TCG names where YGOPRODeck still uses an unofficial name.
 */
import data from '../data/blgg-art.json';

interface BlggData {
  scans: Record<string, number>;
  artReplace: Record<string, number>;
  extraArts: Record<string, Array<{ code: string; productId: number }>>;
  names: Record<string, string>;
}
const DATA = data as BlggData;

const rarKey = (r: string | undefined) => (r ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const nameKey = (s: string | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export function tcgScanUrl(productId: number, small = false): string {
  return 'https://tcgplayer-cdn.tcgplayer.com/product/' + productId + (small ? '_200w.jpg' : '_400w.jpg');
}

/** TCGplayer product id of the official scan for this BLGG printing, or null. */
export function blggScanProduct(setCode: string | undefined, rarity: string | undefined): number | null {
  if (!setCode || !/^BLGG/i.test(setCode.trim())) return null;
  const code = (setCode ?? '').trim().toUpperCase();
  const rar = rarKey(rarity);
  const exact = DATA.scans[code + '|' + rar];
  if (exact) return exact;
  // Rarity missing or spelled differently: use the first scan of this set number.
  const prefix = code + '|';
  const hits = Object.keys(DATA.scans).filter((k) => k.startsWith(prefix));
  if (!hits.length) return null;
  if (rar) {
    const loose = hits.find((k) => k.slice(prefix.length).includes(rar) || rar.includes(k.slice(prefix.length)));
    if (loose) return DATA.scans[loose];
  }
  return DATA.scans[hits.sort()[0]];
}

/** Official scan that replaces a replica YGOPRODeck image id, or null. */
export function replicaReplacement(imageId: number | undefined): number | null {
  if (imageId == null) return null;
  return DATA.artReplace[String(imageId)] ?? null;
}

export interface ExtraArtwork {
  code: string;
  productId: number;
}

/** BLGG alternate arts that are not among the card's YGOPRODeck artworks. */
export function extraArtworksFor(cardName: string | undefined): ExtraArtwork[] {
  const key = nameKey(cardName);
  const official = officialCardName(cardName).toLowerCase();
  return DATA.extraArts[key] ?? DATA.extraArts[official] ?? [];
}

const reverseNames = new Map<string, string>();
for (const [from, to] of Object.entries(DATA.names)) reverseNames.set(nameKey(to), from);

/** Official TCG name when YGOPRODeck uses a different name, otherwise the given name. */
export function officialCardName(name: string | undefined): string {
  const raw = (name ?? '').trim();
  return DATA.names[nameKey(raw)] ?? raw;
}

/** Name YGOPRODeck knows, when the shown name is the official TCG name. */
export function apiCardName(name: string | undefined): string {
  const raw = (name ?? '').trim();
  const back = reverseNames.get(nameKey(raw));
  if (!back) return raw;
  // restore original capitalization from the map key is lowercase; API accepts case-insensitive names.
  return back;
}

/** True when two names are the same card, including unofficial / official TCG aliases. */
export function sameCardName(a: string | undefined, b: string | undefined): boolean {
  return nameKey(officialCardName(a)) === nameKey(officialCardName(b));
}

export const blggScanCount = () => Object.keys(DATA.scans).length;
export const replicaReplacementCount = () => Object.keys(DATA.artReplace).length;
