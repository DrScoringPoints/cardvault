// vc59 QA: Bug 1 (A-Z needed row filled, no duplicate; cleanup merges existing pair) + Bugs 2/3 (Ledger scroll, long names vs date).
// Headless Chrome, phone viewport 412x915. Seeds a COPY of the Dec 24 local collection; never touches cardvault-data.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const OUT = '/workspace/card-collection-app/qa-shots';
const BASE = process.env.CV_URL || 'http://localhost:4189/';
const TAG = process.env.CV_TAG || 'web';
const raw = JSON.parse(fs.readFileSync('/workspace/card-hunt/cardvault-collection.json', 'utf8'));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

async function open(seed) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => { if (!localStorage.getItem('cardvault-collection')) localStorage.setItem('cardvault-collection', s); }, JSON.stringify(seed));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  return { ctx, page };
}
// The app keeps its saved collection in IndexedDB (localStorage is only a small fallback copy).
const stored = (page) => page.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('cardvault'); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const v = await new Promise((res) => { const tx = db.transaction('kv').objectStore('kv').get('collection'); tx.onsuccess = () => res(tx.result); });
  return v && v.collections ? v : JSON.parse(localStorage.getItem('cardvault-collection'));
});
const azRows = async (page, name) => (await stored(page)).collections.find((c) => c.id === 'special-binder-a-z').cards.filter((c) => c.name === name);

// ---------- Bug 1a: needed row gets filled ----------
{
  const d = structuredClone(raw);
  const az = d.collections.find((c) => c.id === 'special-binder-a-z');
  az.cards = az.cards.filter((c) => c.name !== 'Spirit with Eyes of Blue');
  az.cards.push({ id: 'special-binder-a-z:900', name: 'Spirit with Eyes of Blue', number: 'SDWD-EN033', rarity: 'Ultra Rare', price: 0.58, owned: false, set: 'Structure Deck: Blue-Eyes White Destiny' });
  az.removed = (az.removed ?? []).filter((r) => r.key !== 'sdwd-en033|spirit with eyes of blue');
  const { ctx, page } = await open(d);
  await page.goto(BASE + '#/card/' + encodeURIComponent('Spirit with Eyes of Blue'));
  await page.waitForSelector('text=In your collection');
  await page.waitForTimeout(1500);
  const tile = page.locator('.all-printings-panel, section').locator('text=MP25-EN049').first();
  await tile.scrollIntoViewIfNeeded();
  await tile.click();
  await page.waitForSelector('.selected-printing');
  await page.locator('.selected-printing button', { hasText: 'Owned' }).first().click();
  await page.waitForTimeout(1500);
  const rows = await azRows(page, 'Spirit with Eyes of Blue');
  check('Bug1: marking MP25-EN049 keeps exactly one A-Z row', rows.length === 1, JSON.stringify(rows.map((r) => [r.id, r.number, r.owned, r.ownedPrinting])));
  check('Bug1: that row is the original needed row, now owned as MP25-EN049', rows[0]?.number === 'SDWD-EN033' && rows[0]?.owned === true && rows[0]?.ownedPrinting === 'MP25-EN049|starlight rare');
  const list = page.locator('section', { has: page.locator('h2', { hasText: 'In your collection' }) }).last();
  await list.scrollIntoViewIfNeeded();
  const txt = (await list.innerText()).replace(/\s+/g, ' ');
  const azCount = (txt.match(/Special Binder \(A-Z\)/g) ?? []).length;
  check('Bug1: "In your collection" shows one Special Binder (A-Z) entry, owned', azCount === 1 && !/needed/.test(txt), txt);
  await page.screenshot({ path: `${OUT}/${TAG}-bug1-az-filled-one-entry.png` });
  await ctx.close();
}

// ---------- Bug 1b: cleanup merges an existing duplicate pair on load ----------
{
  const d = structuredClone(raw);
  const az = d.collections.find((c) => c.id === 'special-binder-a-z');
  const dup = az.cards.find((c) => c.name === 'Spirit with Eyes of Blue');
  az.cards.push({ id: 'special-binder-a-z:900', name: 'Spirit with Eyes of Blue', number: 'SDWD-EN033', rarity: 'Ultra Rare', price: 0.58, owned: false, set: 'Structure Deck: Blue-Eyes White Destiny' });
  az.removed = (az.removed ?? []).filter((r) => r.key !== 'sdwd-en033|spirit with eyes of blue');
  const { ctx, page } = await open(d);
  await page.goto(BASE + '#/card/' + encodeURIComponent('Spirit with Eyes of Blue'));
  await page.waitForSelector('text=In your collection');
  let rows = [];
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(500);
    rows = await azRows(page, 'Spirit with Eyes of Blue');
    if (rows.length === 1) break;
  }
  check('Bug1 cleanup: duplicate pair merged into one owned row on load', rows.length === 1 && rows[0].owned && rows[0].ownedPrinting === dup.ownedPrinting && rows[0].basis === dup.basis && rows[0].addedAt === dup.addedAt, JSON.stringify(rows));
  const list = page.locator('section', { has: page.locator('h2', { hasText: 'In your collection' }) }).last();
  await list.scrollIntoViewIfNeeded();
  const txt = (await list.innerText()).replace(/\s+/g, ' ');
  check('Bug1 cleanup: list shows a single owned Special Binder (A-Z) entry', (txt.match(/Special Binder \(A-Z\)/g) ?? []).length === 1 && !/needed/.test(txt), txt);
  await page.screenshot({ path: `${OUT}/${TAG}-bug1-cleanup-merged-pair.png` });
  await page.reload(); await page.waitForSelector('text=In your collection'); await page.waitForTimeout(2000);
  check('Bug1 cleanup: still one row after reload (idempotent)', (await azRows(page, 'Spirit with Eyes of Blue')).length === 1);
  await ctx.close();
}

// ---------- Bugs 2 & 3: Ledger ----------
{
  const { ctx, page } = await open(structuredClone(raw));
  await page.goto(BASE + '#/portfolio');
  await page.waitForSelector('.vault-brass-tab');
  await page.waitForTimeout(1500);
  await page.locator('.vault-brass-tab', { hasText: 'LEDGER' }).click();
  await page.waitForSelector('.ledger-stack');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${TAG}-bug23-ledger-top.png` });
  const m = await page.evaluate(() => {
    const pg = document.querySelector('.portfolio-page');
    const rows = [...document.querySelectorAll('.ledger-stack .row.row-as-btn')];
    const pickups = [...document.querySelectorAll('.ledger-stack section')][0].querySelectorAll('.row.row-as-btn');
    const overlaps = [];
    for (const r of rows) {
      const main = r.querySelector('.row-main'); const side = [...r.children].find((c) => c !== main);
      if (!main || !side) continue;
      const a = main.getBoundingClientRect(), b = side.getBoundingClientRect();
      const name = r.querySelector('.row-name');
      const nr = name.getBoundingClientRect();
      const hit = !(nr.right <= b.left + 0.5 || nr.left >= b.right - 0.5 || nr.bottom <= b.top + 0.5 || nr.top >= b.bottom - 0.5);
      const mainHit = !(a.right <= b.left + 0.5 || a.left >= b.right - 0.5);
      if (hit || mainHit) overlaps.push(name.textContent);
      if (nr.right > document.documentElement.clientWidth) overlaps.push('offscreen:' + name.textContent);
    }
    const long = [...pickups].map((r) => r.querySelector('.row-name')).find((n) => /Nervedo/.test(n.textContent));
    return {
      overflow: getComputedStyle(pg).overflow, pageH: pg.getBoundingClientRect().height,
      docH: document.documentElement.scrollHeight, vh: window.innerHeight,
      pickupRows: pickups.length, overlaps,
      nervedo: long ? { text: long.textContent, lines: Math.round(long.getBoundingClientRect().height / parseFloat(getComputedStyle(long).lineHeight)) } : null,
      lastRowBottom: rows.length ? rows[rows.length - 1].getBoundingClientRect().bottom + window.scrollY : null,
    };
  });
  console.log('ledger metrics', JSON.stringify(m));
  check('Bug3: no ledger name overlaps its date/price column', m.overlaps.length === 0, JSON.stringify(m.overlaps));
  check('Bug3: long name "Nervedo the Shadebeast Power Patron" wraps onto more than one line', !!m. nervedo && m. nervedo.lines >= 2, JSON.stringify(m. nervedo));
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.move(200, 600);
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => ({ y: window.scrollY, max: document.documentElement.scrollHeight - window.innerHeight }));
  const lastVisible = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.ledger-stack .row')];
    const last = rows[rows.length - 1].getBoundingClientRect();
    return { top: last.top, bottom: last.bottom, vh: window.innerHeight };
  });
  check('Bug2: Ledger page scrolls', after.max > 0 && after.y > before, JSON.stringify({ before, ...after, docH: m.docH, vh: m.vh }));
  check('Bug2: last Ledger row fully visible after scrolling to the bottom', lastVisible.bottom <= lastVisible.vh + 1 && lastVisible.top >= 0, JSON.stringify(lastVisible));
  await page.screenshot({ path: `${OUT}/${TAG}-bug2-ledger-scrolled-bottom.png` });
  // long-name row close-up
  const nerv = page.locator('.ledger-stack .row', { hasText: 'Nervedo' }).first();
  if (await nerv.count()) { await nerv.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/${TAG}-bug3-ledger-long-name.png` }); }
  // Trophy tab still locked to one cabinet viewport
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.vault-brass-tab', { hasText: 'TROPHY CASE' }).click();
  await page.waitForTimeout(800);
  const t = await page.evaluate(() => { const pg = document.querySelector('.portfolio-page'); return { overflow: getComputedStyle(pg).overflow, h: pg.getBoundingClientRect().height, scrollTab: pg.classList.contains('is-scroll-tab') }; });
  check('Trophy Case tab keeps its one-viewport cabinet layout', t.overflow === 'hidden' && !t.scrollTab, JSON.stringify(t));
  await page.screenshot({ path: `${OUT}/${TAG}-trophy-unchanged.png` });
  await ctx.close();
}
await browser.close();
const bad = results.filter((r) => !r.ok).length;
console.log(`RESULT ${results.length - bad}/${results.length} passed`);
fs.writeFileSync(`${OUT}/${TAG}-results.json`, JSON.stringify(results, null, 2));
process.exit(bad ? 1 : 0);
