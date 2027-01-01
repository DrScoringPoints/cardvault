#!/usr/bin/env node
/**
 * Fetches Unlimited, 1st Edition, and Limited Edition TCGplayer market prices from tcgcsv.com
 * and writes public/tcgcsv-prices.json for the app to load.
 *
 * TCGCSV guidelines (https://tcgcsv.com/docs): honest custom User-Agent, at least 100 ms between
 * requests, one request at a time, each file requested once, no daily archives, check
 * last-updated.txt first and skip the full pull when nothing is new.
 *
 * The live published file carries the rolling 90-day history forward. Any failure exits 1 and
 * leaves the output untouched. A skip writes changed=false to GITHUB_OUTPUT.
 *
 * Options / env:
 *   --force                 pull even if last-updated.txt is not newer
 *   --previous <file>       previous published snapshot (default: download the live site's file)
 *   --out <file>            output (default public/tcgcsv-prices.json)
 *   --no-extras             skip the card-name list and Extended Art map refresh (daily job)
 *   --save-live <file>      save the previous snapshot for final publish validation
 *   CARDVAULT_PRICE_SOURCE  previous published file URL
 */
import { readFileSync, writeFileSync, existsSync, statSync, appendFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mapGroup, PRICE_MAPPING_VERSION, unmappedPriceNumbers } from './tcgcsv-map.mjs';
import { addDay, badPullReason, snapshotCounts, dropOverCapPrices, validateSnapshot, assertHistoryPreserved, encodeHistory } from './price-history.mjs';
import { downloadLive, saveText, PUBLISHED, UA } from './price-publish.mjs';
import { mergeSnapshots, readGitHistory, readPastGroupSnapshots } from './price-history-git.mjs';
import { backfillGroupHistory, compactGroupSnapshot, GROUP_HISTORY_VERSION } from './price-history-groups.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return null;
  if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(name + ' needs a value');
  return args[i + 1];
};
const outPath = opt('--out') ?? join(root, 'public/tcgcsv-prices.json');
const families = JSON.parse(readFileSync(join(root, 'src/data/reprint-families.json'), 'utf8'));
const HOST = 'https://tcgcsv.com';
const BASE = HOST + '/tcgplayer/2';
const GAP_MS = 110;
const PRODUCTS_CACHE = join(process.env.TMPDIR || '/tmp', 'cardvault-tcgcsv-products-cache.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastAt = 0;
let requests = 0;
let pulled = false;

/** One request at a time, at least GAP_MS after the previous one. */
async function get(url, asText = false) {
  const wait = lastAt + GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastAt = Date.now();
  requests++;
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (res.status === 403 || res.status === 429) throw new Error(url + ' -> ' + res.status + ' (blocked or throttled)');
  if (!res.ok) throw new Error(url + ' -> ' + res.status);
  if (asText) return res.text();
  const data = await res.json();
  if (!data || data.success === false || !Array.isArray(data.results)) throw new Error(url + ' -> invalid response');
  return data.results;
}

function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
}

async function previousSnapshot() {
  const file = opt('--previous');
  let result;
  if (file) {
    const text = readFileSync(file, 'utf8');
    const snap = JSON.parse(text);
    validateSnapshot(snap);
    result = { snap, text };
  } else {
    let gitHist = null;
    try { gitHist = readGitHistory(); }
    catch (err) {
      if (process.env.CARDVAULT_HISTORY_GIT !== 'optional') throw err;
      console.error(err.message);
    }
    let live = null;
    let liveErr = null;
    try { live = await downloadLive(); }
    catch (err) { liveErr = err; }
    if (gitHist && live) {
      const snap = mergeSnapshots(gitHist.snap, live.snap);
      result = { snap, text: JSON.stringify(snap), live };
    } else if (gitHist) {
      console.log('live price file unavailable; using git price history');
      result = { ...gitHist, live: null };
    } else if (live) {
      result = { ...live, live };
    } else {
      throw liveErr ?? new Error('could not read the previous price history');
    }
  }
  const baseline = opt('--save-live');
  if (baseline) saveText(baseline, result.text);
  return { snap: result.snap, from: file ?? PUBLISHED, live: result.live ?? (file ? null : result) };
}

function writeSnapshot(snap) {
  saveText(outPath + '.tmp', JSON.stringify(snap));
  renameSync(outPath + '.tmp', outPath);
}

function output(changed) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'changed=' + (changed ? 'true' : 'false') + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, changed ? 'Price file updated.\n' : 'No new TCGCSV prices; nothing to update.\n');
  }
}

async function main() {
  const previous = await previousSnapshot();
  const { snap: prev, from } = previous;
  let history = prev.history;

  // Only the first run has a live file without history. Keep a good bundled history if one exists.
  if (history === undefined && !opt('--previous') && existsSync(outPath)) {
    const local = readJson(outPath);
    if (local?.history !== undefined) {
      validateSnapshot(local, { requireHistory: true });
      history = local.history;
    }
  }
  console.log('previous snapshot: ' + from + ' (prices ' + prev.fetchedAt + ', history days ' + (prev.history?.days.length ?? 0) + ')');

  const updated = (await get(HOST + '/last-updated.txt', true)).trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(updated) || !Number.isFinite(Date.parse(updated))) {
    throw new Error('invalid TCGCSV last-updated value');
  }
  const updatedDay = updated.slice(0, 10);
  if (prev.tcgcsvUpdated && Date.parse(updated) < Date.parse(prev.tcgcsvUpdated)) {
    throw new Error('TCGCSV last-updated ' + updated + ' is older than the published ' + prev.tcgcsvUpdated);
  }
  if (history?.days?.length && updatedDay < history.days[history.days.length - 1]) {
    throw new Error('TCGCSV day ' + updatedDay + ' is older than the saved history');
  }

  const migrateGroups = history !== undefined && prev.groupHistoryVersion !== GROUP_HISTORY_VERSION;
  if (migrateGroups) {
    const past = !opt('--previous') ? readPastGroupSnapshots(history.days) : [];
    // The merged previous snapshot is the newest value for its day.
    const prevDay = compactGroupSnapshot({ ...prev, history });
    history = encodeHistory(backfillGroupHistory(history, [...past, prevDay]));
    console.log('added per-group price history from saved daily snapshots');
  }

  if (!args.includes('--force') && prev.tcgcsvUpdated === updated && prev.history !== undefined && prev.priceMappingVersion === PRICE_MAPPING_VERSION) {
    console.log('TCGCSV last-updated ' + updated + ' is unchanged since the last pull; skipping.');
    // Carry the live prices into a website push even when TCGCSV has nothing new.
    const out = { ...prev, history: encodeHistory(migrateGroups ? history : prev.history), groupHistoryVersion: GROUP_HISTORY_VERSION };
    if (migrateGroups) out.fetchedAt = new Date().toISOString();
    dropOverCapPrices(out);
    if (migrateGroups && prev.history !== undefined) assertHistoryPreserved(prev, out);
    writeSnapshot(out);
    const live = previous.live;
    const liveBehind = !opt('--previous') && (!live || live.snap.fetchedAt !== out.fetchedAt || live.snap.tcgcsvUpdated !== out.tcgcsvUpdated);
    if (liveBehind) console.log('live site is behind the saved price history; deploying the saved file.');
    output(liveBehind || migrateGroups);
    return;
  }
  console.log('TCGCSV last-updated: ' + updated);

  const familySpecs = new Map();
  for (const f of families) for (const p of f.printings) familySpecs.set(p.tcgcsvGroupId, p);

  const catalog = await get(BASE + '/groups');
  const index = catalog.map((g) => ({ id: g.groupId, name: g.name ?? '', abbreviation: g.abbreviation ?? '' })).filter((g) => g.id && g.name);

  const groups = {};
  const productsCache = [];
  for (const [idx, g] of index.entries()) {
    const spec = familySpecs.get(g.id);
    const prod = await get(BASE + '/' + g.id + '/products');
    const price = await get(BASE + '/' + g.id + '/prices');
    productsCache.push({ groupId: g.id, abbreviation: g.abbreviation ?? '', products: prod });
    const printings = mapGroup(prod, price, spec ? { code: spec.code, region: spec.region } : undefined);
    const unknown = unmappedPriceNumbers(prod, spec);
    if (unknown.length) console.warn(`::warning title=Unmapped card numbers::${g.name}: ${unknown.join(', ')}`);
    const before = prev.groups?.[String(g.id)];
    let result = printings;
    if (!printings.length && before?.printings?.length) {
      console.warn(`::warning title=Previous prices retained::${g.name} came through empty; keeping its previous TCGplayer prices.`);
      result = before.printings;
    }
    groups[String(g.id)] = { printingId: spec?.id, code: spec?.code ?? g.abbreviation, region: spec?.region, printings: result };
    if ((idx + 1) % 50 === 0 || idx === index.length - 1) {
      process.stderr.write('[' + (idx + 1) + '/' + index.length + '] ' + (g.abbreviation || g.id) + ' ' + g.name + ': ' + printings.length + ' cards\n');
    }
  }

  // A set temporarily missing from TCGCSV's group list keeps its last published prices.
  for (const [id, before] of Object.entries(prev.groups ?? {})) {
    if (!groups[id] && before?.printings?.length) {
      console.warn(`::warning title=Previous prices retained::Group ${id} is missing from the group list; keeping its previous TCGplayer prices.`);
      groups[id] = before;
      const oldIndex = (prev.index ?? []).find((g) => String(g.id) === id);
      if (oldIndex) index.push(oldIndex);
    }
  }

  // Groups with no card printings (no products, or sealed product only) are not stored as empty price groups.
  // The full set list stays in index, so every Yu-Gi-Oh TCGplayer set is still covered.
  const omittedEmptyGroups = [];
  for (const id of Object.keys(groups)) {
    if (!(groups[id].printings || []).length) {
      omittedEmptyGroups.push(Number(id) || id);
      delete groups[id];
    }
  }

  const snapshot = {
    fetchedAt: new Date().toISOString(),
    tcgcsvUpdated: updated,
    format: 3,
    priceMappingVersion: PRICE_MAPPING_VERSION,
    omittedEmptyGroups,
    source: 'https://tcgcsv.com/tcgplayer/2 — Unlimited market per number + rarity (art variants such as Extended Art keep their own rarity row), plus 1st Edition and Limited Edition where listed (never invented)',
    index,
    groups,
  };

  dropOverCapPrices(snapshot);
  const bad = badPullReason(snapshot, prev);
  if (bad) throw new Error('bad daily pull rejected (' + bad + ')');

  snapshot.groupHistoryVersion = GROUP_HISTORY_VERSION;
  snapshot.history = encodeHistory(addDay(history, snapshot, updatedDay));
  assertHistoryPreserved(prev, snapshot);
  if (history !== undefined && prev.history === undefined) {
    // The first live run must also preserve any bundled history it started from.
    const seed = { ...prev, history };
    assertHistoryPreserved(seed, snapshot);
  }
  writeSnapshot(snapshot);
  pulled = true;
  output(true);
  // Products already downloaded above, reused by the Extended Art map so no file is requested twice.
  try { writeFileSync(PRODUCTS_CACHE, JSON.stringify({ tcgcsvUpdated: updated, groups: productsCache })); } catch { /* optional */ }
  const c = snapshotCounts(snapshot);
  console.log('wrote ' + outPath + ' (' + statSync(outPath).size + ' bytes, ' + c.groups + ' groups, ' + c.rows + ' rows, ' + c.priced + ' priced, history days ' + snapshot.history.days.length + ', ' + requests + ' TCGCSV requests)');
}

let code = 0;
try {
  await main();
} catch (err) {
  console.error((process.env.GITHUB_ACTIONS ? '::error::' : '') + 'price refresh failed: ' + err.message + '; keeping the previous file');
  process.exit(1);
}

if (!args.includes('--no-extras') && pulled) {
  // Same Pages step also refreshes the name list used for hyphen-insensitive search.
  try {
    const { refreshCardNames } = await import('./refresh-card-names.mjs');
    await refreshCardNames();
  } catch (err) {
    const { outPath: namesPath } = await import('./refresh-card-names.mjs');
    if (existsSync(namesPath)) console.error('card names refresh failed (' + err.message + '); keeping existing list');
    else throw err;
  }

  // vc57: keep the Extended Art scan map (src/data/extended-art-images.json) in step with the price snapshot.
  try {
    const { refreshExtendedArtImages } = await import('./refresh-extended-art-images.mjs');
    await refreshExtendedArtImages({ productsCache: existsSync(PRODUCTS_CACHE) ? readJson(PRODUCTS_CACHE) : null });
  } catch (err) {
    console.error('extended art image refresh failed (' + err.message + ')');
  }
}

process.exit(code);
