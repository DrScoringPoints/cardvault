#!/usr/bin/env node
/**
 * vc57: writes src/data/extended-art-images.json — the TCGplayer product id of every Extended Art printing's own
 * scan (tcgcsv product list), keyed by the set number + rarity label the app shows. The app bundles it and loads
 * https://tcgplayer-cdn.tcgplayer.com/product/<id>_400w.jpg (thumbnails _200w.jpg) inline.
 * Run by scripts/refresh-reprint-prices.mjs after the price snapshot. If tcgcsv is down and a map exists, keep it.
 */
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildExtendedArtMap } from './extended-art-map.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const outPath = join(root, 'src/data/extended-art-images.json');
const BASE = 'https://tcgcsv.com/tcgplayer/2';
const UA = 'CardVault-tcgcsv-prices/1.0.2';

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(url + ' -> ' + res.status);
  return res.json();
}

export async function refreshExtendedArtImages() {
  try {
    const catalog = (await getJson(BASE + '/groups')).results ?? [];
    const groups = new Array(catalog.length);
    let i = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (i < catalog.length) {
        const idx = i++;
        const g = catalog[idx];
        const prod = await getJson(BASE + '/' + g.groupId + '/products');
        groups[idx] = { groupId: g.groupId, abbreviation: g.abbreviation ?? '', products: prod.results ?? [] };
      }
    }));
    const { images, arts } = buildExtendedArtMap(groups);
    if (!Object.keys(images).length) throw new Error('no Extended Art products found');
    const out = {
      fetchedAt: new Date().toISOString(),
      source: 'https://tcgcsv.com/tcgplayer/2/<group>/products — Extended Art products; image https://tcgplayer-cdn.tcgplayer.com/product/<productId>_400w.jpg',
      images,
      arts,
    };
    writeFileSync(outPath, JSON.stringify(out, null, 1) + '\n');
    console.log('wrote ' + outPath + ' (' + statSync(outPath).size + ' bytes, ' + Object.keys(images).length + ' Extended Art printings, ' + arts.length + ' unique scans)');
    return out;
  } catch (err) {
    if (existsSync(outPath)) {
      console.error('extended art image refresh failed (' + err.message + '); keeping existing map');
      return null;
    }
    throw err;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await refreshExtendedArtImages();
