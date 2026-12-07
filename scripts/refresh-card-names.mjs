#!/usr/bin/env node
/**
 * Writes public/card-names.json (official card names only) so name search can
 * match hyphens, spaces and punctuation without sending the whole YGOPRODeck
 * database to the phone. The price-refresh script also runs this; if the API
 * is down and a file already exists, keep it.
 */
import { writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const outPath = join(root, 'public/card-names.json');
const API = 'https://db.ygoprodeck.com/api/v7/cardinfo.php';
const UA = 'CardVault-card-names/1.0.5.1';

export async function refreshCardNames() {
  const res = await fetch(API, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${API} -> ${res.status}`);
  const json = await res.json();
  const names = [...new Set((json.data ?? []).map((c) => c.name).filter((n) => typeof n === 'string' && n))].sort((a, b) => a.localeCompare(b));
  if (names.length < 1000) throw new Error(`card name list too small (${names.length})`);
  const snapshot = {
    fetchedAt: new Date().toISOString(),
    source: 'https://db.ygoprodeck.com/api/v7/cardinfo.php — card names only, for hyphen-insensitive search',
    names,
  };
  writeFileSync(outPath, JSON.stringify(snapshot));
  console.log(`wrote ${outPath} (${statSync(outPath).size} bytes, ${names.length} names)`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  try {
    await refreshCardNames();
  } catch (err) {
    if (existsSync(outPath)) {
      console.error(`card names refresh failed (${err.message}); keeping existing list`);
      process.exit(0);
    }
    console.error(err);
    process.exit(1);
  }
}
