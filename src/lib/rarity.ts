/**
 * Rarity names differ between YGOPRODeck (card data) and TCGplayer/tcgcsv (prices). The price lookup is by exact number and rarity,
 * so a name the snapshot spells differently shows a dash instead of a price. This is the one place that maps them.
 *
 * - Rarity Collection sets RA01 to RA05 list Prismatic Collector's Rare and Prismatic Ultimate Rare; YGOPRODeck says
 *   Collector's Rare and Ultimate Rare there. Everywhere else those names stay as they are (old sets keep plain Ultimate Rare).
 * - A few YGOPRODeck spellings of the same rarity: "Starfoil" (tcgcsv: Starfoil Rare), "Ultra Rare (Pharaoh's Rare)"
 *   (tcgcsv: Ultra Pharaoh's Rare), and the odd casing "PLatinum Secret Rare".
 */

const RARITY_COLLECTION = /^RA0[1-5]-/i;

const ALIASES: Record<string, string> = {
  starfoil: 'Starfoil Rare',
  "ultra rare (pharaoh's rare)": "Ultra Pharaoh's Rare",
  'ultra rare (pharaoh’s rare)': "Ultra Pharaoh's Rare",
  'platinum secret rare': 'Platinum Secret Rare',
};

const PRISMATIC: Record<string, string> = {
  "collector's rare": "Prismatic Collector's Rare",
  'collector’s rare': "Prismatic Collector's Rare",
  'ultimate rare': 'Prismatic Ultimate Rare',
};

/** The name to show and to price-match for this printing: the tcgcsv spelling where it differs. */
export function canonicalRarity(setCode: string | undefined, rarity: string | undefined): string {
  const r = (rarity ?? '').replace(/\s+/g, ' ').trim();
  if (!r) return '';
  const key = r.toLowerCase();
  if (setCode && RARITY_COLLECTION.test(setCode.trim()) && PRISMATIC[key]) return PRISMATIC[key];
  return ALIASES[key] ?? r;
}

/** "RA04-EN018|collector's rare" (older saved id) and "RA04-EN018|prismatic collector's rare" are the same printing. */
export function canonicalPrintingId(id: string | undefined): string {
  if (!id) return '';
  const i = id.indexOf('|');
  if (i < 0) return id;
  const code = id.slice(0, i);
  return `${code.toUpperCase()}|${canonicalRarity(code, id.slice(i + 1)).toLowerCase()}`;
}

export const samePrintingId = (a: string | undefined, b: string | undefined) => !!a && !!b && canonicalPrintingId(a) === canonicalPrintingId(b);
