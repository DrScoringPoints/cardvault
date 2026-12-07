#!/usr/bin/env node
/**
 * Fetches Unlimited and 1st Edition TCGplayer market prices from tcgcsv.com
 * (Node has no CORS) and writes public/tcgcsv-prices.json for the app to load
 * same-origin. The Pages workflow runs this before build. If tcgcsv is down
 * and a snapshot already exists, keep it and exit 0.
 */
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = join(root, 'public/tcgcsv-prices.json');
const families = JSON.parse(readFileSync(join(root, 'src/data/reprint-families.json'), 'utf8'));
const BASE = 'https://tcgcsv.com/tcgplayer/2';
const UA = 'CardVault-tcgcsv-prices/1.0.2';
const CONCURRENCY = 6;

function ext(p, key) {
  return (p.extendedData ?? []).find((e) => e.name === key)?.value ?? '';
}

function parseSetNumber(number) {
  const m = String(number).toUpperCase().trim().match(/^([A-Z0-9]+)-(EN|E)?(\d+)$/);
  if (!m) return null;
  return { code: m[1], region: m[2] ?? '', suffix: Number(m[3]) };
}

function numberMatchesSpec(number, spec) {
  if (!spec) return true;
  const p = parseSetNumber(number);
  return !!p && p.code === spec.code.toUpperCase() && p.region === spec.region;
}

function market(row) {
  const n = row?.marketPrice;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

function pickUnlimitedMarket(rows) {
  if (!rows.length) return null;
  const unl = rows.find((r) => /unlimited/i.test(r.subTypeName ?? ''));
  const normal = rows.find((r) => /normal/i.test(r.subTypeName ?? ''));
  const row = unl ?? (rows.length === 1 ? rows[0] : undefined) ?? normal;
  return market(row);
}

function pickFirstEditionMarket(rows) {
  const row = rows.find((r) => /1st edition/i.test(r.subTypeName ?? ''));
  return market(row);
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

function mapGroup(products, prices, spec) {
  const byId = new Map();
  for (const row of prices) {
    const list = byId.get(row.productId) ?? [];
    list.push(row);
    byId.set(row.productId, list);
  }
  // One row per number + rarity: MAMO-EN001 Ultra Rare and Starlight Rare are different prices.
  const seen = new Map();
  for (const p of products) {
    const number = ext(p, 'Number');
    if (spec && !numberMatchesSpec(number, spec)) continue;
    const parsed = parseSetNumber(number);
    if (!parsed) continue;
    const rarity = ext(p, 'Rarity');
    const rows = byId.get(p.productId) ?? [];
    const rec = { number, rarity, price: pickUnlimitedMarket(rows), price1st: pickFirstEditionMarket(rows) };
    const key = `${number.toUpperCase()}|${rarity.toLowerCase()}`;
    const prev = seen.get(key);
    if (!prev || (prev[1].price == null && rec.price != null)) seen.set(key, [parsed.suffix, rec]);
  }
  return [...seen.values()].sort((a, b) => a[0] - b[0] || a[1].number.localeCompare(b[1].number) || a[1].rarity.localeCompare(b[1].rarity));
}

async function fetchGroup(groupId, spec) {
  const [prod, price] = await Promise.all([
    getJson(`${BASE}/${groupId}/products`),
    getJson(`${BASE}/${groupId}/prices`),
  ]);
  return mapGroup(prod.results ?? [], price.results ?? [], spec);
}

async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }));
  return out;
}

async function main() {
  const familySpecs = new Map();
  for (const f of families) {
    for (const p of f.printings) familySpecs.set(p.tcgcsvGroupId, p);
  }

  let catalog;
  try {
    catalog = (await getJson(`${BASE}/groups`)).results ?? [];
  } catch (err) {
    if (existsSync(outPath)) {
      console.error(`refresh failed (${err.message}); keeping existing snapshot`);
      process.exit(0);
    }
    console.error(err);
    process.exit(1);
  }

  const index = catalog.map((g) => ({
    id: g.groupId,
    name: g.name ?? '',
    abbreviation: g.abbreviation ?? '',
  })).filter((g) => g.id && g.name);

  const groups = {};
  try {
    await pool(index, CONCURRENCY, async (g, idx) => {
      const spec = familySpecs.get(g.id);
      const printings = await fetchGroup(g.id, spec ? { code: spec.code, region: spec.region } : undefined);
      groups[String(g.id)] = {
        printingId: spec?.id,
        code: spec?.code ?? g.abbreviation,
        region: spec?.region,
        printings,
      };
      if ((idx + 1) % 25 === 0 || idx === index.length - 1) {
        const priced1st = printings.filter(([, r]) => r.price1st != null).length;
        process.stderr.write(`[${idx + 1}/${index.length}] ${g.abbreviation || g.id} ${g.name}: ${printings.length} cards, ${priced1st} with 1st Ed\n`);
      }
    });
  } catch (err) {
    if (existsSync(outPath)) {
      console.error(`refresh failed (${err.message}); keeping existing snapshot`);
      process.exit(0);
    }
    console.error(err);
    process.exit(1);
  }

  const snapshot = {
    fetchedAt: new Date().toISOString(),
    format: 2,
    source: 'https://tcgcsv.com/tcgplayer/2 — Unlimited market per number + rarity, plus 1st Edition where listed (never invented)',
    index,
    groups,
  };
  writeFileSync(outPath, JSON.stringify(snapshot));
  console.log(`wrote ${outPath} (${statSync(outPath).size} bytes, ${index.length} groups)`);
}

await main();
