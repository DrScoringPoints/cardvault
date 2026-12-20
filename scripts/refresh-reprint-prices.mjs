#!/usr/bin/env node
/**
 * Fetches Unlimited, 1st Edition, and Limited Edition TCGplayer market prices from tcgcsv.com
 * (Node has no CORS) and writes public/tcgcsv-prices.json for the app to load
 * same-origin. The Pages workflow runs this before build. If tcgcsv is down
 * and a snapshot already exists, keep it and exit 0.
 */
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mapGroup } from './tcgcsv-map.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = join(root, 'public/tcgcsv-prices.json');
const families = JSON.parse(readFileSync(join(root, 'src/data/reprint-families.json'), 'utf8'));
const BASE = 'https://tcgcsv.com/tcgplayer/2';
const UA = 'CardVault-tcgcsv-prices/1.0.2';
const CONCURRENCY = 6;

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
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
        const pricedLe = printings.filter(([, r]) => r.priceLe != null).length;
        process.stderr.write(`[${idx + 1}/${index.length}] ${g.abbreviation || g.id} ${g.name}: ${printings.length} cards, ${priced1st} with 1st Ed, ${pricedLe} with Limited\n`);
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
    format: 3,
    source: 'https://tcgcsv.com/tcgplayer/2 — Unlimited market per number + rarity (art variants such as Extended Art keep their own rarity row), plus 1st Edition and Limited Edition where listed (never invented)',
    index,
    groups,
  };
  writeFileSync(outPath, JSON.stringify(snapshot));
  console.log(`wrote ${outPath} (${statSync(outPath).size} bytes, ${index.length} groups)`);
}

await main();

// Same Pages step also refreshes the name list used for hyphen-insensitive search.
try {
  const { refreshCardNames } = await import('./refresh-card-names.mjs');
  await refreshCardNames();
} catch (err) {
  const { existsSync } = await import('node:fs');
  const { outPath: namesPath } = await import('./refresh-card-names.mjs');
  if (existsSync(namesPath)) console.error(`card names refresh failed (${err.message}); keeping existing list`);
  else throw err;
}

// vc57: keep the Extended Art scan map (src/data/extended-art-images.json) in step with the price snapshot.
try {
  const { refreshExtendedArtImages } = await import('./refresh-extended-art-images.mjs');
  await refreshExtendedArtImages();
} catch (err) {
  console.error('extended art image refresh failed (' + err.message + ')');
}
