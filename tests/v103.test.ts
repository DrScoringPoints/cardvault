import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseBackup } from '../src/lib/backup';
import { mergeAppData, mergeCards, syncFingerprint } from '../src/lib/sync';
import { collectionWorth, freshBasis } from '../src/lib/stats';
import { buildSnapshot, gainChange, movers, tradeList, wantListText } from '../src/lib/portfolio';
import { wishLow } from '../src/lib/wishlist';
import { milesBetween, parseCrystalCommerce, shopsWithin, GOODYEAR, titleMatchesCard, SHOPS } from '../src/lib/shops';
import { inScope, scopeCardCount } from '../src/lib/dashboard-order';
import type { AppData, Card, Collection } from '../src/lib/types';

const card = (p: Partial<Card>): Card => ({ id: 'c1', number: 'LOB-EN001', name: 'Blue-Eyes White Dragon', rarity: 'Ultra Rare', price: 10, owned: true, ...p });
const col = (cards: Card[], p: Partial<Collection> = {}): Collection => ({ id: 'lob', name: 'Legend of Blue Eyes', kind: 'binder', source: 'x', cards, ...p });
const doc = (p: Partial<AppData> = {}): AppData => ({ version: 1, collections: [], trunks: [], updatedAt: '2026-12-01T00:00:00Z', ...p });

describe('1.0.3 schema', () => {
  it('loads a 1.0.2 file unchanged and round-trips the new optional sections', () => {
    const old = parseBackup({ version: 1, collections: [col([card({})])], trunks: [] });
    expect(old.wishlist).toBeUndefined();
    expect(old.collections[0].cards[0].basis).toBeUndefined();
    const raw = JSON.parse(JSON.stringify(doc({
      gainsSince: '2026-12-06',
      collections: [col([card({ condition: 'LP', qty: 3, basis: 25.5, paid: 8.5, addedAt: '2026-12-06T10:00:00Z' })])],
      snapshots: [{ date: '2026-12-06', worth: 25.5, owned: 1, at: '2026-12-06T10:00:00Z', basis: 25.5, gain: 0 }],
      priceMarks: [{ date: '2026-12-06', prices: { 'LOB-EN001|ultra rare|unl': 10 } }],
      wishlist: [{ id: 'w1', name: 'Dark Magician', setCode: '', rarity: '', edition: 'any', target: 5, addedAt: 'a', updatedAt: 'a' }],
      boxChecks: [{ id: 'b1', setName: 'Phantom Nightmare', paid: 80, pulls: [{ name: 'X', number: 'PHNI-EN001', rarity: 'Secret Rare', price: 20 }], at: 'a', updatedAt: 'a' }],
    })));
    const back = parseBackup(raw);
    expect(back.collections[0].cards[0]).toMatchObject({ condition: 'LP', qty: 3, basis: 25.5, paid: 8.5 });
    expect(back.snapshots?.[0].gain).toBe(0);
    expect(back.wishlist?.[0].name).toBe('Dark Magician');
    expect(back.boxChecks?.[0].pulls).toHaveLength(1);
    expect(back.gainsSince).toBe('2026-12-06');
  });

  it('merges wishlist tombstones, snapshots by day, and owned fields with the tick', () => {
    const a = doc({ wishlist: [{ id: 'w1', name: 'A', setCode: '', rarity: '', edition: 'any', target: 1, addedAt: '1', updatedAt: '1' }], snapshots: [{ date: '2026-12-05', worth: 1, owned: 1, at: '1' }] });
    const b = doc({ wishlist: [{ id: 'w1', name: 'A', setCode: '', rarity: '', edition: 'any', target: 1, addedAt: '1', updatedAt: '2', deleted: true }], snapshots: [{ date: '2026-12-06', worth: 2, owned: 1, at: '2' }] });
    const m = mergeAppData(a, b);
    expect(m.wishlist?.[0].deleted).toBe(true);
    expect(m.snapshots?.map((s) => s.date)).toEqual(['2026-12-05', '2026-12-06']);
    const merged = mergeCards([card({ ownedUpdatedAt: '1', basis: 10 })], [card({ ownedUpdatedAt: '2', basis: 12, qty: 2 })]);
    expect(merged[0]).toMatchObject({ basis: 12, qty: 2 });
    const unowned = mergeCards([card({ ownedUpdatedAt: '1', basis: 10 })], [card({ ownedUpdatedAt: '2', owned: false })]);
    expect(unowned[0].owned).toBe(false); expect(unowned[0].basis).toBe(10); // kept for a re-check (Devin, 4:33 PM)
    expect(syncFingerprint(doc({ wishlist: a.wishlist }))).not.toBe(syncFingerprint(doc()));
  });
});

describe('worth, basis and gains', () => {
  it('applies qty and the condition multiplier; basis prefers paid', () => {
    const c = col([card({ qty: 2, condition: 'LP' })]);
    expect(collectionWorth([c]).value).toBeCloseTo(17);
    expect(freshBasis(card({ qty: 2, condition: 'LP' }))).toBeCloseTo(17);
    expect(freshBasis(card({ qty: 2, paid: 4 }))).toBe(8);
  });

  it('additions do not count as gains; price moves do', () => {
    const day1 = [col([card({ basis: 10 })])];
    const s1 = buildSnapshot(day1, [], [], new Date(2026, 11, 1, 12))!.snap;
    expect(s1.gain).toBe(0);
    // a week later: a $50 card was added at market, and Blue-Eyes went 10 -> 12
    const day8 = [col([card({ basis: 10, price: 12 }), card({ id: 'c2', number: 'LOB-EN005', name: 'Exodia', price: 50, basis: 50 })])];
    const g = collectionWorth(day8);
    const ch = gainChange([s1], g.trackedValue - g.basis, 7, '2026-12-08');
    expect(ch?.diff).toBeCloseTo(2);
  });

  it('movers compare live prices with an earlier price mark', () => {
    const m = movers([col([card({ price: 15 })])], [{ date: '2026-12-01', prices: { 'LOB-EN001|ultra rare|unl': 10 } }], '2026-12-06');
    expect(m.up[0].diff).toBeCloseTo(5);
  });

  it('trade list keeps one copy', () => {
    expect(tradeList([col([card({ qty: 3 })])]).total).toBeCloseTo(20);
    expect(wantListText('T', [{ name: 'A', number: 'X-EN001', rarity: 'Rare' }])).toBe('T\n• A — X-EN001 — Rare');
  });
});

describe('wishlist and scope', () => {
  it('wishLow picks the wanted printing or the cheapest priced one', () => {
    const info = { printings: [{ setName: 'a', setCode: 'A-EN001', rarity: 'Rare', price: 3 }, { setName: 'b', setCode: 'B-EN001', rarity: 'Rare', price: 1 }, { setName: 'c', setCode: 'C-EN001', rarity: 'Rare', price: null }] };
    expect(wishLow({ setCode: '', rarity: '' }, info)?.price).toBe(1);
    expect(wishLow({ setCode: 'a-en001', rarity: 'rare' }, info)?.price).toBe(3);
    expect(wishLow({ setCode: 'C-EN001', rarity: '' }, info)).toBeNull();
  });

  it('header scope counts every collection by default, unloaded sets by official size', () => {
    const unloaded = col([], { id: 's', kind: 'set', officialCount: 100, cardsLoaded: false });
    const started = col([card({})]);
    expect(inScope([unloaded, started], 'all')).toHaveLength(2);
    expect(inScope([unloaded, started], 'started')).toHaveLength(1);
    expect(scopeCardCount(unloaded)).toBe(100);
  });

  it('wishlist-check.mjs prints hits from a collection file + price file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cv-'));
    writeFileSync(join(dir, 'c.json'), JSON.stringify(doc({ wishlist: [
      { id: '1', name: 'A', setCode: '', rarity: '', edition: 'any', target: 2, addedAt: '', updatedAt: '' },
      { id: '2', name: 'B', setCode: 'B-EN001', rarity: 'Rare', edition: 'any', target: 2, addedAt: '', updatedAt: '' },
      { id: '3', name: 'C', setCode: '', rarity: '', edition: 'any', target: 9, addedAt: '', updatedAt: '', deleted: true },
    ] })));
    writeFileSync(join(dir, 'p.json'), JSON.stringify({ A: [{ setCode: 'A-EN001', rarity: 'Rare', price: 1.5 }], B: [{ setCode: 'B-EN001', rarity: 'Rare', price: 3 }] }));
    const out = JSON.parse(execFileSync('node', ['scripts/wishlist-check.mjs', join(dir, 'c.json'), '--prices', join(dir, 'p.json')], { encoding: 'utf8' }));
    expect(out.checked).toBe(2);
    expect(out.hits.map((h: { name: string }) => h.name)).toEqual(['A']);
  });
});

describe('local shops', () => {
  it('sorts by distance from Goodyear and honors the radius', () => {
    const list = shopsWithin(50);
    expect(list[0].city).toBe('Goodyear');
    expect(list.every((s, i) => i === 0 || s.miles >= list[i - 1].miles)).toBe(true);
    expect(shopsWithin(10).length).toBeLessThan(list.length);
    expect(milesBetween(GOODYEAR, GOODYEAR)).toBe(0);
    expect(SHOPS.some((s) => /tucson/i.test(s.city))).toBe(false);
  });

  it('matches exact card names only', () => {
    expect(titleMatchesCard('Dark Magician - LOB-EN005 - Ultra Rare', 'Dark Magician')).toBe(true);
    expect(titleMatchesCard('Dark Magician (7th Art) (Platinum Secret Rare)', 'Dark Magician')).toBe(true);
    expect(titleMatchesCard('Dark Magician Girl - MFC-000', 'Dark Magician')).toBe(false);
  });

  it('parses CrystalCommerce add-to-cart forms', () => {
    const html = `<li class="product"><a href="/catalog/x/ash/1" itemprop="url">x</a>
      <form class="add-to-cart-form" data-vid="9" data-name="Ash Blossom &amp; Joyous Spring - RA01-EN008 - Secret Rare - 1st Edition" data-price="$5.21" data-variant="Light Play: Glendale, English">
      <input class="qty" max="4" name="qty"></form></li>`;
    const [l] = parseCrystalCommerce(html, 'https://shop.test', 's');
    expect(l).toMatchObject({ name: 'Ash Blossom & Joyous Spring', setCode: 'RA01-EN008', price: 5.21, qty: 4, condition: 'Light Play', location: 'Glendale', edition: '1st Edition', url: 'https://shop.test/catalog/x/ash/1' });
  });
});

describe('TCGplayer Pro storefront query', () => {
  it('returns in-stock English SKUs for the exact card only', async () => {
    const { queryShop } = await import('../src/lib/shops');
    const shop = { id: 'play-or-draw-avondale', name: 'Play or Draw', city: 'Avondale', address: '', lat: 0, lng: 0, searchUrl: '', query: { kind: 'tcgpro' as const, base: 'https://playordraw.tcgplayerpro.com' } };
    const http = async (r: { url: string }) => r.url.includes('/api/catalog/search')
      ? { status: 200, text: JSON.stringify({ products: { items: [
        { id: 1, name: 'Ash Blossom & Joyous Spring', rarityName: 'Prismatic Secret Rare', setName: "2022 Tin of the Pharaoh's Gods", setUrlName: 't', productUrlName: 'ash', productLineUrlName: 'yugioh' },
        { id: 2, name: 'Ash Blossom & Joyous Spring (Quarter Century Secret Rare)', setName: 'RA01', setUrlName: 'r', productUrlName: 'ash2' },
        { id: 3, name: 'Ash Blossom Fan Art', setName: 'X' },
      ] } }) }
      : { status: 200, text: JSON.stringify([{ productId: 1, skus: [{ conditionName: 'Lightly Played 1st Edition', languageName: 'English', price: 4.99, quantity: 2 }, { conditionName: 'Near Mint', languageName: 'English', price: 9, quantity: 0 }] }, { productId: 2, skus: [] }]) };
    const got = await queryShop(shop, 'Ash Blossom & Joyous Spring', http as never);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ price: 4.99, qty: 2, edition: '1st Edition', condition: 'Lightly Played', setName: "2022 Tin of the Pharaoh's Gods", url: 'https://playordraw.tcgplayerpro.com/catalog/yugioh/t/ash/1' });
  });
});
