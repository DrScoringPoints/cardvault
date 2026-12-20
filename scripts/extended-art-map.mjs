/**
 * vc57: pure builder for the extended-art image map (scripts/refresh-extended-art-images.mjs and tests).
 *
 * tcgcsv lists every Extended Art product with "(Extended Art)" in its name and its own TCGplayer product image,
 * which is the real extended-art scan. The app's price snapshot labels an art variant "Ultra Rare (Extended Art)"
 * only when a regular product shares its number + rarity; otherwise the extended art IS that rarity row
 * (e.g. MAMS-EN120 Ultra Rare, MAMO-EN001 Starlight Rare). So each product is keyed by the rarity label the app
 * shows for it, using the same split rule as scripts/tcgcsv-map.mjs.
 */
import { artVariantOf, ext, parseSetNumber } from './tcgcsv-map.mjs';

export const isExtendedArtProduct = (p) => /\(\s*extended art\s*\)/i.test(String(p?.name ?? '')) || /\bextended art\b/i.test(artVariantOf(p?.name));

/** Same key shape as printingKey(): LOB-001 and LOB-EN001 match, rarity lower-cased. */
export const extArtKey = (code, rarity) =>
  String(code ?? '').trim().toUpperCase().replace(/-EN(?=\d)/, '-') + '|' + String(rarity ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

const rarityRank = (r) => (/ultra/i.test(r) ? 0 : /starlight/i.test(r) ? 2 : 1);

/**
 * groups: Array<{ groupId, abbreviation, products }>
 * Returns { images: { key: productId }, arts: Array<{ code, name, productId }> }
 * arts: one entry per unique extended-art scan (one per set number; Ultra Rare scan preferred over the Starlight foil).
 */
export function buildExtendedArtMap(groups) {
  const images = {};
  const byScan = new Map();
  for (const g of groups) {
    const products = g.products ?? [];
    const plain = new Set();
    for (const p of products) {
      const number = ext(p, 'Number');
      if (!number || !parseSetNumber(number) || artVariantOf(p.name)) continue;
      plain.add(number.toUpperCase() + '|' + ext(p, 'Rarity').toLowerCase());
    }
    for (const p of products) {
      if (!isExtendedArtProduct(p) || !(p.productId > 0)) continue;
      const number = ext(p, 'Number');
      if (!number || !parseSetNumber(number)) continue;
      const rarity = ext(p, 'Rarity');
      const split = plain.has(number.toUpperCase() + '|' + rarity.toLowerCase());
      const label = split ? rarity + ' (Extended Art)' : rarity;
      images[extArtKey(number, label)] = p.productId;
      const scanKey = number.toUpperCase();
      const name = String(p.name).replace(/\s*\((?:starlight rare|ultra rare)\)\s*/i, ' ').replace(/\s*\(extended art\)\s*/i, '').replace(/\s+/g, ' ').trim();
      const prev = byScan.get(scanKey);
      if (!prev || rarityRank(rarity) < rarityRank(prev.rarity)) byScan.set(scanKey, { code: number.toUpperCase(), name, productId: p.productId, rarity });
    }
  }
  const sortedImages = {};
  for (const k of Object.keys(images).sort()) sortedImages[k] = images[k];
  const arts = [...byScan.values()].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })).map(({ code, name, productId }) => ({ code, name, productId }));
  return { images: sortedImages, arts };
}
