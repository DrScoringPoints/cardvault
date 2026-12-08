import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLOCK_TTL_MS, OK_TTL_MS, RATE_LIMIT_TTL_MS, SHOP_CACHE_KEY, agoLabel, cachedShopResult, checkShopCached } from '../src/lib/shop-cache';
import { SHOPS, type Http, type HttpReq } from '../src/lib/shops';
import { createScrollMemory } from '../src/lib/dashboard-order';

const mem = (init: Record<string, string> = {}) => {
  const m = { ...init };
  return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; }, raw: m };
};
const shop = (id: string) => SHOPS.find((s) => s.id === id)!;
const CC_HTML = (name: string, price: string) => `<li class="product"><a href="/catalog/x/1" itemprop="url"></a><form class="add-to-cart-form" data-vid="9" data-name="${name} - ABCD-EN001 - Rare - 1st Edition" data-price="$${price}" data-variant="Near Mint: Glendale, English"><input max="2"></form></li>`;
const okHttp = (calls: HttpReq[]): Http => async (r) => { calls.push(r); return { status: 200, text: CC_HTML('Dark Magician', '1.25') }; };
const statusHttp = (status: number, calls: HttpReq[]): Http => async (r) => { calls.push(r); return { status, text: '' }; };

describe('shop cache', () => {
  const amazing = shop('amazing-discoveries-glendale');

  it('asks once, then answers from cache until it expires', async () => {
    const st = mem(); const calls: HttpReq[] = [];
    const a = await checkShopCached(st, amazing, 'Dark Magician', okHttp(calls), { now: 1000 });
    expect(a.s).toBe('ok');
    if (a.s === 'ok') expect(a.listings[0]).toMatchObject({ price: 1.25, qty: 2, setCode: 'ABCD-EN001' });
    const n = calls.length;
    await checkShopCached(st, amazing, 'dark magician', okHttp(calls), { now: 1000 + OK_TTL_MS - 1 });
    expect(calls.length).toBe(n);
    await checkShopCached(st, amazing, 'Dark Magician', okHttp(calls), { now: 1000 + OK_TTL_MS + 1 });
    expect(calls.length).toBeGreaterThan(n);
  });

  it('force asks again for stock but a cached 403 is never retried early, for any card', async () => {
    const st = mem(); const calls: HttpReq[] = [];
    const b = await checkShopCached(st, amazing, 'Dark Magician', statusHttp(403, calls), { now: 5 });
    expect(b).toMatchObject({ s: 'blocked', until: 5 + BLOCK_TTL_MS });
    const n = calls.length;
    const again = await checkShopCached(st, amazing, 'Blue-Eyes White Dragon', statusHttp(403, calls), { now: 6, force: true });
    expect(again.s).toBe('blocked');
    expect(calls.length).toBe(n);
    expect(cachedShopResult(st, amazing, 'Anything', 5 + BLOCK_TTL_MS + 1)).toBeUndefined();
  });

  it('rate limits are remembered for an hour; network errors are not remembered', async () => {
    const st = mem(); const calls: HttpReq[] = [];
    const r = await checkShopCached(st, amazing, 'Dark Magician', statusHttp(429, calls), { now: 0 });
    expect(r).toMatchObject({ s: 'blocked', until: RATE_LIMIT_TTL_MS });
    const st2 = mem();
    await expect(checkShopCached(st2, amazing, 'Dark Magician', async () => { throw new Error('timed out'); })).rejects.toThrow('timed out');
    expect(st2.raw[SHOP_CACHE_KEY]).toBeUndefined();
  });

  it('a later good answer clears an old block', async () => {
    const st = mem(); const calls: HttpReq[] = [];
    await checkShopCached(st, amazing, 'Dark Magician', statusHttp(403, calls), { now: 0 });
    const ok = await checkShopCached(st, amazing, 'Dark Magician', okHttp(calls), { now: BLOCK_TTL_MS + 1 });
    expect(ok.s).toBe('ok');
    expect(cachedShopResult(st, amazing, 'Dark Magician', BLOCK_TTL_MS + 2)?.s).toBe('ok');
  });

  it('fails quietly on corrupt or full storage', async () => {
    expect(cachedShopResult(mem({ [SHOP_CACHE_KEY]: '{nope' }), amazing, 'x')).toBeUndefined();
    expect(cachedShopResult(mem({ [SHOP_CACHE_KEY]: '[1,2]' }), amazing, 'x')).toBeUndefined();
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    const res = await checkShopCached(full, amazing, 'Dark Magician', okHttp([]));
    expect(res.s).toBe('ok');
  });

  it('keeps the cache small', async () => {
    const st = mem();
    for (let i = 0; i < 170; i++) await checkShopCached(st, amazing, `Card ${i}`, async () => ({ status: 200, text: '' }), { now: i });
    expect(Object.keys(JSON.parse(st.raw[SHOP_CACHE_KEY])).length).toBeLessThanOrEqual(150);
  });

  it('labels age in plain words', () => {
    expect(agoLabel(0, 20_000)).toBe('just now');
    expect(agoLabel(0, 12 * 60_000)).toBe('12 min ago');
    expect(agoLabel(0, 3 * 3_600_000)).toBe('3 h ago');
    expect(agoLabel(0, 72 * 3_600_000)).toBe('3 d ago');
  });
});

describe('shop list is honest', () => {
  it('every shop without a live query says why it is a link', () => {
    for (const s of SHOPS.filter((x) => !x.query)) expect(s.linkReason, s.id).toBeTruthy();
  });
  it('J and J (sealed only) is a labeled link, not a live shop', () => {
    const jj = shop('jandj-gaming-factory');
    expect(jj.query).toBeUndefined();
    expect(jj.linkReason).toMatch(/no singles/i);
  });
  it('live shops that are blocked or robots-limited carry a plain note', () => {
    for (const s of SHOPS.filter((x) => x.query)) expect(s.note, s.id).toBeTruthy();
  });
  it('Next Level Gaming and both Play or Draw shops are labeled links (TCGplayer Pro 403)', () => {
    for (const id of ['next-level-gaming', 'play-or-draw-avondale', 'play-or-draw-surprise']) {
      const s = shop(id);
      expect(s.query, id).toBeUndefined();
      expect(s.linkReason, id).toMatch(/TCGplayer Pro|403/);
    }
  });
  it('only Amazing Discoveries (3 locations) and Sun Valley Gaming have live stock', () => {
    expect(SHOPS.filter((s) => s.query).map((s) => s.id).sort()).toEqual([
      'amazing-discoveries-chandler',
      'amazing-discoveries-gilbert',
      'amazing-discoveries-glendale',
      'sun-valley-gaming',
    ]);
  });
  it('the Android bridge only allows hosts of live shops, with the honest user agent', () => {
    const kt = readFileSync('android/app/src/main/java/com/cardvault/app/ShopBridge.kt', 'utf8');
    const allowed = [...kt.slice(kt.indexOf('ALLOWED_HOSTS')).matchAll(/"([a-z0-9.-]+\.[a-z]+)"/g)].map((m) => m[1]).sort();
    const live = [...new Set(SHOPS.filter((s) => s.query).map((s) => new URL(s.query!.base).host))].sort();
    expect(allowed).toEqual(live);
    // Follows the app version in package.json, so a version bump doesn't need a test edit.
    const version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
    expect(kt).toContain(`USER_AGENT = "CardVault/${version}"`);
    expect(kt).not.toMatch(/Mozilla|Chrome/);
  });
});

describe('remembered Collections scroll', () => {
  it('saves while on screen and freezes at the moment of leaving', () => {
    const st = mem(); const m = createScrollMemory(st);
    m.track(900); m.track(1400);
    m.leave(1400);
    m.track(0); // router scroll-to-top
    m.track(300); // document shrank, browser clamped
    m.leave(120);
    expect(m.read()).toBe(1400);
  });
  it('a tile click saves before the hash changes, and the later hashchange cannot overwrite it', () => {
    const st = mem(); const m = createScrollMemory(st);
    m.track(500);
    m.leave(800); // click
    m.leave(60); // hashchange after the next page already clamped
    expect(createScrollMemory(st).read()).toBe(800);
  });
  it('reads 0 for nothing, junk, or blocked storage', () => {
    expect(createScrollMemory(mem()).read()).toBe(0);
    expect(createScrollMemory(mem({ 'cardvault-dash-scroll': 'abc' })).read()).toBe(0);
    expect(createScrollMemory({ getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } }).read()).toBe(0);
  });
});

describe('phone header scroll margin', () => {
  it('anchors and focus stop below the live sticky header height', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    expect(css).toMatch(/html\s*\{\s*scroll-padding-top:\s*calc\(var\(--top-h, 56px\) \+ 12px\)/);
    expect(css).toMatch(/\[id\], \.panel, \.group-head\s*\{\s*scroll-margin-top:\s*calc\(var\(--top-h, 56px\) \+ 12px\)/);
  });
});
