import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { dropOverCapPrices, validateSnapshot, assertHistoryPreserved } from './price-history.mjs';
import { readGitHistory } from './price-history-git.mjs';

export const PUBLISHED = process.env.CARDVAULT_PRICE_SOURCE ?? 'https://drscoringpoints.github.io/cardvault/tcgcsv-prices.json';
export const UA = 'CardVault-tcgcsv-prices/1.1.4.7 (personal collection app; one sync per day)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const hash = (text) => createHash('sha256').update(text).digest('hex');

/** Download the live file. Never substitute a local copy when it cannot be read. */
export async function downloadLive() {
  const delays = [2000, 5000, 10000];
  const testDelay = process.env.CARDVAULT_RETRY_MS;
  let last;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const res = await fetch(PUBLISHED, {
        headers: { 'User-Agent': UA, 'Cache-Control': 'no-cache' },
        cache: 'no-store',
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      const snap = JSON.parse(text);
      validateSnapshot(snap);
      return { snap, text };
    } catch (err) {
      last = err;
      console.error('live price file attempt ' + (attempt + 1) + '/' + (delays.length + 1) + ' failed: ' + err.message);
      if (attempt < delays.length) await sleep(testDelay !== undefined ? Number(testDelay) : delays[attempt]);
    }
  }
  throw new Error('could not read the live price file; stopping without deploying (' + last?.message + ')');
}

export function saveText(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export async function verifyFinal(file, baseline) {
  const previousText = readFileSync(baseline, 'utf8');
  const previous = JSON.parse(previousText);
  const next = JSON.parse(readFileSync(file, 'utf8'));
  if (dropOverCapPrices(next)) writeFileSync(file, JSON.stringify(next));
  assertHistoryPreserved(previous, next);
  const gitHist = readGitHistory();
  if (gitHist) assertHistoryPreserved(gitHist.snap, next);
  let live = null;
  try { live = await downloadLive(); }
  catch (err) {
    if (!gitHist) throw err;
    console.log('live price file unavailable during validation; git price history was checked');
  }
  if (live) assertHistoryPreserved(live.snap, next);
  if (live && hash(live.text) !== hash(previousText) && !gitHist) {
    // Refuse any change so the next run starts from the newer live file.
    throw new Error('the live price file changed during this run; stopping without deploying');
  }
  console.log('validated ' + file + ': ' + next.history.days.length + ' history days, live history preserved');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  try {
    if (args.length !== 2) throw new Error('usage: node scripts/price-publish.mjs <final-file> <live-baseline>');
    await verifyFinal(args[0], args[1]);
  } catch (err) {
    console.error((process.env.GITHUB_ACTIONS ? '::error::' : '') + err.message);
    process.exit(1);
  }
}
