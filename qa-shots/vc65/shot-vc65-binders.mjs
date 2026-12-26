
import { chromium } from '/workspace/duelists-row/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const raw = fs.readFileSync('/workspace/cv-vc64-data/collection.json', 'utf8');
const out = '/workspace/card-collection-app/qa-shots/vc65';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = {};
const stored = (page) => page.evaluate(async () => { const db = await new Promise((res, rej) => { const r = indexedDB.open('cardvault'); r.onsuccess = () => res(r.result); r.onerror = rej; }); const v = await new Promise((res) => { const tx = db.transaction('kv').objectStore('kv').get('collection'); tx.onsuccess = () => res(tx.result); }); return v && v.collections ? v : JSON.parse(localStorage.getItem('cardvault-collection')); });
const customs = async (page) => (await stored(page)).collections.filter((c) => c.kind === 'custom').map((c) => c.id + '|' + c.name + '|' + c.cards.length);
const trunksList = (page) => page.evaluate(() => [...document.querySelectorAll('.vault-trunk-row')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()));
for (const [w, h] of [[360, 800], [412, 915]]) {
  const tag = w + 'x' + h;
  const R = results[tag] = {};
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => { if (!localStorage.getItem('cardvault-collection')) localStorage.setItem('cardvault-collection', s); sessionStorage.setItem('cardvault-vault-splash-seen', '1'); }, raw);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const go = async (hash, ms = 7000) => { await page.goto('http://127.0.0.1:4265/' + hash); await page.waitForTimeout(ms); };
  // Binders page: Trunks tab has + New Binder
  await go('#/binders');
  await page.locator('.vault-brass-tab', { hasText: 'TRUNKS' }).click(); await page.waitForTimeout(1500);
  R.trunksBefore = await trunksList(page);
  R.newBtn = await page.evaluate(() => { const b = document.querySelector('.vault-new-binder-big'); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.innerText, w: Math.round(r.width), h: Math.round(r.height), clipped: b.scrollWidth > b.clientWidth + 1 }; });
  await page.screenshot({ path: out + '/' + tag + '_binders_new_button.png' });
  await page.locator('.vault-new-binder-big').click(); await page.waitForTimeout(800);
  R.modal = await page.locator('[role=dialog]').innerText();
  await page.screenshot({ path: out + '/' + tag + '_binders_new_modal.png' });
  await page.fill('#new-col-name', 'Trade Binder');
  await page.locator('[role=dialog] button', { hasText: 'Create' }).click(); await page.waitForTimeout(3000);
  R.afterCreate = { hash: await page.evaluate(() => location.hash), customs: await customs(page) };
  await page.screenshot({ path: out + '/' + tag + '_binders_created.png' });
  // add a card to it
  const add = page.locator('input[placeholder*="jinzo"]').first();
  if (await add.count()) { await add.fill('Dark Magician'); await page.waitForTimeout(2500); }
  R.addBox = await add.count();
  await page.reload(); await page.waitForTimeout(7000);
  R.afterReload = { hash: await page.evaluate(() => location.hash), customs: await customs(page) };
  await go('#/binders');
  await page.locator('.vault-brass-tab', { hasText: 'TRUNKS' }).click(); await page.waitForTimeout(1500);
  R.trunksAfter = await trunksList(page);
  await page.screenshot({ path: out + '/' + tag + '_binders_trunks_listed.png' });
  // Collections: Other & Custom tile shows the name; + New Binder button
  await go('#/collections?era=other');
  R.collectionsNewBtn = await page.evaluate(() => { const b = document.querySelector('.vault-new-binder-btn'); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.innerText, w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), vw: innerWidth, clipped: b.scrollWidth > b.clientWidth + 1 }; });
  R.otherTiles = await page.evaluate(() => [...document.querySelectorAll('.velvet-bay')].map((b) => b.getAttribute('aria-label') + ' | name shown: ' + (getComputedStyle(b.querySelector('.velvet-set-name')).display !== 'none') + ' "' + b.querySelector('.velvet-set-name').innerText + '"'));
  R.railClipped = await page.evaluate(() => [...document.querySelectorAll('.vault-case-rail *')].filter((n) => n.children.length === 0 && n.scrollWidth > n.clientWidth + 1).map((n) => n.innerText));
  await page.screenshot({ path: out + '/' + tag + '_collections_custom_tile.png' });
  R.errs = errs;
  await ctx.close();
}
fs.writeFileSync(out + '/binders-results.json', JSON.stringify(results, null, 2));
await browser.close();
console.log(JSON.stringify(results, null, 1));
