// Live shop queries from Node (no CORS). Skipped unless LIVE_SHOPS=1. Writes a summary for the release notes.
import { describe, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { SHOPS, queryShop, shopsWithin, type Http } from '../src/lib/shops';

const UA = 'CardVault/1.0.5.1 (personal card tracker; +https://drscoringpoints.github.io/cardvault/)'; // the honest agent the app uses; never swap in a browser UA
const memo = new Map<string, Promise<{ status: number; text: string }>>();
const http: Http = (r) => {
  const k = `${r.method} ${r.url} ${r.body ?? ''}`;
  if (!memo.has(k)) memo.set(k, fetch(r.url, { method: r.method, body: r.body, headers: { 'User-Agent': UA, Accept: r.json ? 'application/json' : 'text/html,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9', ...(r.json && r.body ? { 'Content-Type': 'application/json' } : {}) } }).then(async (x) => ({ status: x.status, text: await x.text() })));
  return memo.get(k)!;
};

describe.runIf(process.env.LIVE_SHOPS === '1')('live shops', () => {
  it('queries every queryable shop for known cards', async () => {
    const cards = (process.env.LIVE_CARDS ?? 'Ash Blossom & Joyous Spring|Dark Magician|Effect Veiler').split('|');
    const report: Record<string, unknown> = { at: new Date().toISOString(), radius50: shopsWithin(50).map((s) => `${s.name} (${s.city}) ${s.miles.toFixed(1)} mi${s.query ? ' LIVE' : ' link'}`) };
    for (const card of cards) {
      const rows: Record<string, unknown> = {};
      for (const shop of SHOPS.filter((s) => s.query)) {
        try {
          const l = await queryShop(shop, card, http);
          rows[shop.id] = { count: l.length, sample: l.slice(0, 3).map((x) => `${x.name} | ${x.setCode || x.setName} | ${x.rarity} | ${x.edition} | ${x.condition} | $${x.price} | qty ${x.qty ?? '?'} | ${x.location ?? ''} | ${x.url}`) };
        } catch (e) { rows[shop.id] = { error: (e as Error).message }; }
      }
      report[card] = rows;
    }
    writeFileSync('/workspace/cardvault-105-notes/live-shops.json', JSON.stringify(report, null, 2));
  }, 180000);
});
