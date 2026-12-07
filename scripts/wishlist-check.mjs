#!/usr/bin/env node
// Wishlist price check for a daily routine. No dependencies (Node 18+ for fetch).
//
//   node scripts/wishlist-check.mjs <collection.json> [--prices prices.json]
//
// Reads the CardVault collection.json (synced to your data repo), and prints JSON of
// wishlist items whose current low price is at or below the target. Prices come from --prices when given,
// otherwise from the free YGOPRODeck API (one request per card, ~4 per second) for the list of printings, with
// each printing's price replaced by the app's tcgcsv snapshot (public/tcgcsv-prices.json, or --snapshot file)
// for the same number + rarity, so the script and the app agree. --snapshot none skips it.
// prices.json format: { "Card Name": [ { "setCode": "LOB-EN001", "rarity": "Ultra Rare", "price": 12.5 }, ... ] }
// Exit code 0 always when the check ran (hits or not); 1 on bad input.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const pi = args.indexOf('--prices');
const pricesFile = pi >= 0 ? args[pi + 1] : null;
if (!file) { console.error('usage: node scripts/wishlist-check.mjs <collection.json> [--prices prices.json]'); process.exit(1); }

let data;
try { data = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`Can't read ${file}: ${e.message}`); process.exit(1); }
const wishes = (Array.isArray(data.wishlist) ? data.wishlist : []).filter((w) => w && !w.deleted && w.name && typeof w.target === 'number');
const given = pricesFile ? JSON.parse(readFileSync(pricesFile, 'utf8')) : null;
const si = args.indexOf('--snapshot');
const snapFile = si >= 0 ? args[si + 1] : join(dirname(fileURLToPath(import.meta.url)), '../public/tcgcsv-prices.json');
const snap = !given && snapFile !== 'none' && existsSync(snapFile) ? JSON.parse(readFileSync(snapFile, 'utf8')) : null;

// Same index as src/lib/tcgcsv.ts buildPriceIndex: exact number + rarity; reprint-family groups win, else the lower price.
const norm = (r) => String(r ?? '').toLowerCase().replace(/[^a-z]/g, '');
const index = new Map();
if (snap) {
  const fam = new Set();
  const groups = Object.values(snap.groups ?? {}).sort((a, b) => Number(!a.printingId) - Number(!b.printingId));
  for (const g of groups) for (const [, rec] of g.printings ?? []) {
    const k = rec.number.toUpperCase(); const list = index.get(k) ?? [];
    const i = list.findIndex((r) => norm(r.rarity) === norm(rec.rarity));
    if (i < 0) list.push(rec);
    else if (!fam.has(list[i]) && rec.price != null && (list[i].price == null || rec.price < list[i].price)) list[i] = rec;
    if (g.printingId) fam.add(rec);
    index.set(k, list);
  }
}
function snapPrice(setCode, rarity) {
  const rows = index.get(String(setCode).toUpperCase());
  if (!rows?.length) return undefined;
  return rows.find((r) => norm(r.rarity) === norm(rarity)) ?? (rows.length === 1 ? rows[0] : undefined);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function printingsFor(name) {
  if (given) return given[name] ?? null;
  const res = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?name=${encodeURIComponent(name)}`);
  if (res.status === 400) return null;
  if (!res.ok) throw new Error(`YGOPRODeck HTTP ${res.status}`);
  const json = await res.json();
  const card = json.data?.[0];
  return (card?.card_sets ?? []).map((s) => {
    const row = { setCode: s.set_code ?? '', rarity: s.set_rarity ?? '', price: Number(s.set_price) || null, price1st: null };
    const hit = snapPrice(row.setCode, row.rarity);
    return hit ? { ...row, price: hit.price ?? row.price, price1st: hit.price1st ?? null } : row;
  });
}

/** Same rule as the app (src/lib/wishlist.ts wishLow): wanted printing, or the cheapest priced printing for "any". */
function low(w, printings) {
  const code = (w.setCode || '').trim().toUpperCase();
  const rar = (w.rarity || '').trim().toLowerCase();
  const first = w.edition === '1st';
  const rows = (printings ?? []).map((p) => (first && p.price1st > 0 ? { ...p, price: p.price1st } : p)).filter((p) => p.price != null && p.price > 0
    && (!code || String(p.setCode).toUpperCase() === code)
    && (!code || !rar || String(p.rarity).toLowerCase() === rar));
  if (!rows.length) return null;
  return rows.reduce((a, b) => (b.price < a.price ? b : a));
}

const hits = [], misses = [], errors = [];
const cache = new Map();
for (const w of wishes) {
  try {
    if (!cache.has(w.name)) { cache.set(w.name, await printingsFor(w.name)); if (!given) await sleep(250); }
    const best = low(w, cache.get(w.name));
    const row = { name: w.name, setCode: w.setCode || 'any', rarity: w.rarity || '', edition: w.edition || 'any', target: w.target, low: best?.price ?? null, lowSetCode: best?.setCode ?? null, lowRarity: best?.rarity ?? null };
    if (best && best.price <= w.target) hits.push(row); else misses.push(row);
  } catch (e) { errors.push({ name: w.name, error: e.message }); }
}
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), source: given ? pricesFile : snap ? `tcgcsv snapshot ${snap.fetchedAt} (TCGplayer market), YGOPRODeck where not listed` : 'YGOPRODeck (TCGplayer market)', checked: wishes.length, hits, notYet: misses, errors }, null, 2));
