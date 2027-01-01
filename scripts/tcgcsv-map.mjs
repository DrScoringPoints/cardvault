/**
 * Pure tcgcsv product + price mapping, shared by scripts/refresh-reprint-prices.mjs and the tests.
 * One snapshot row per card number + rarity.
 */

export function ext(p, key) {
  return (p.extendedData ?? []).find((e) => e.name === key)?.value ?? '';
}

export function parseSetNumber(number) {
  const m = String(number).toUpperCase().trim().match(/^([A-Z0-9]+)-(EN|E)?(\d+)$/);
  if (!m) return null;
  return { code: m[1], region: m[2] ?? '', suffix: Number(m[3]) };
}

/** English price-feed numbers, including deck variants (LEDD-ENC33), promos (ANPR-ENSE1) and tokens. */
export const PRICE_MAPPING_VERSION = 2;
export function parsePriceNumber(number) {
  const standard = parseSetNumber(number);
  if (standard) return standard;
  const n = String(number ?? '').toUpperCase().trim();
  const m = n.match(/^([A-Z0-9]+)-(EN[A-Z]{1,3})(\d+)$/);
  if (m) return { code: m[1], region: m[2], suffix: Number(m[3]) };
  const token = n.match(/^([A-Z0-9]+)-(EN|E)(TKN|TK)\d*$/);
  if (token) return { code: token[1], region: token[2], suffix: 0 };
  // Other distinct card numbers, such as redemption replacements (EOJ-EN004K), stay separate.
  const other = n.match(/^([A-Z0-9]+)-([A-Z]*)(\d+)([A-Z]*)$/);
  if (other) return { code: other[1], region: other[2], suffix: Number(other[3]) };
  return null;
}

/** Numbered English cards that the price feed could not read. */
export function unmappedPriceNumbers(products, spec) {
  if (spec) return [];
  const out = new Set();
  for (const p of products) {
    const n = String(ext(p, 'Number') ?? '').toUpperCase().trim();
    if (/^[A-Z0-9]+-EN/.test(n) && !parsePriceNumber(n)) out.add(n);
  }
  return [...out];
}

export function numberMatchesSpec(number, spec) {
  if (!spec) return true;
  const p = parseSetNumber(number);
  return !!p && p.code === spec.code.toUpperCase() && p.region === spec.region;
}

export function market(row) {
  const n = row?.marketPrice;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

export function isLimitedSubtype(name) {
  const t = (name ?? '').trim().toLowerCase();
  return t === 'limited' || t === 'limited edition';
}

export function pickUnlimitedMarket(rows) {
  if (!rows.length) return null;
  const unl = rows.find((r) => (r.subTypeName ?? '').trim().toLowerCase() === 'unlimited');
  if (unl) return market(unl);
  // Limited is its own edition; a "Normal" sealed-product row next to it is not the card price.
  if (rows.some((r) => isLimitedSubtype(r.subTypeName))) return null;
  const playable = rows.filter((r) => !/1st edition/i.test(r.subTypeName ?? ''));
  const normal = playable.find((r) => (r.subTypeName ?? '').trim().toLowerCase() === 'normal');
  // Modern TCG rows are often 1st Edition only. A lone 1st Edition market is the card's
  // listed price (also stored as price1st). Do not drop it.
  const row = playable.length === 1 ? playable[0] : normal ?? (rows.length === 1 ? rows[0] : undefined);
  return market(row);
}

export function pickFirstEditionMarket(rows) {
  const row = rows.find((r) => /1st edition/i.test(r.subTypeName ?? ''));
  return market(row);
}

export function pickLimitedEditionMarket(rows) {
  const row = rows.find((r) => isLimitedSubtype(r.subTypeName));
  return market(row);
}

/**
 * The art-variant tag in a product name: "(Extended Art)", "(Alternate Art)", "(Emblazoned Alternate Art)".
 * TCGplayer lists an extended art card under the SAME set number and rarity as the regular card
 * (MAMS-EN007 Ultra Rare is $0.78, MAMS-EN007 Ultra Rare "(Extended Art)" is $34.25), so rarity alone cannot tell them apart.
 */
export function artVariantOf(productName) {
  for (const m of String(productName ?? '').matchAll(/\(([^()]*)\)/g)) {
    if (/\b(extended|alternate|alt) art\b/i.test(m[1])) return m[1].trim();
  }
  return '';
}

/**
 * One row per number + rarity: MAMO-EN001 Ultra Rare and Starlight Rare are different prices.
 * A product tagged as an art variant that would share its number + rarity with another product keeps its own row,
 * with the tag in the rarity ("Ultra Rare (Extended Art)"), so the regular printing's price is never used for it
 * and the extended art price is never used for the regular one.
 */
export function mapGroup(products, prices, spec) {
  const byId = new Map();
  for (const row of prices) {
    const list = byId.get(row.productId) ?? [];
    list.push(row);
    byId.set(row.productId, list);
  }
  const items = [];
  const taken = new Map();
  for (const p of products) {
    const number = ext(p, 'Number');
    if (spec && !numberMatchesSpec(number, spec)) continue;
    const parsed = spec ? parseSetNumber(number) : parsePriceNumber(number);
    if (!parsed) continue;
    const rarity = ext(p, 'Rarity');
    const art = artVariantOf(p.name);
    const base = `${number.toUpperCase()}|${rarity.toLowerCase()}`;
    items.push({ p, number, parsed, rarity, art, base });
    if (!art) taken.set(base, true);
  }
  // An art variant is only split off when a regular (untagged) product already holds its number + rarity.
  const seen = new Map();
  for (const { p, number, parsed, rarity, art, base } of items) {
    const split = art && taken.has(base);
    const label = split ? `${rarity} (${art})` : rarity;
    const rows = byId.get(p.productId) ?? [];
    const rec = { number, rarity: label, price: pickUnlimitedMarket(rows), price1st: pickFirstEditionMarket(rows), priceLe: pickLimitedEditionMarket(rows) };
    const key = `${number.toUpperCase()}|${label.toLowerCase()}`;
    const prev = seen.get(key);
    if (!prev || (prev[1].price == null && rec.price != null)) seen.set(key, [parsed.suffix, rec]);
  }
  return [...seen.values()].sort((a, b) => a[0] - b[0] || a[1].number.localeCompare(b[1].number) || a[1].rarity.localeCompare(b[1].rarity));
}
