
import { chromium } from '/workspace/duelists-row/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const raw = fs.readFileSync('/workspace/cv-vc64-data/collection.json', 'utf8');
const out = '/workspace/card-collection-app/qa-shots/vc64';
fs.mkdirSync(out, { recursive: true });
const BASE = 'http://127.0.0.1:4265/';
const profile = fs.mkdtempSync('/var/tmp/cv64-profile-');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = { profile };
const blaze = (d) => { const c = d.collections.find((c) => c.id === 'glorious-victors'); return c.cards.filter((x) => x.name === 'Trirealm Rift Blaze').map((x) => ({ owned: x.owned, ownedPrinting: x.ownedPrinting, basis: x.basis, addedAt: x.addedAt, extraLive: (x.extraOwned || []).filter((e) => !e.deleted).map((e) => e.ownedPrinting) })); };
const stored = (page) => page.evaluate(async () => { const db = await new Promise((res, rej) => { const r = indexedDB.open('cardvault'); r.onsuccess = () => res(r.result); r.onerror = rej; }); const v = await new Promise((res) => { const tx = db.transaction('kv').objectStore('kv').get('collection'); tx.onsuccess = () => res(tx.result); }); return v && v.collections ? v : JSON.parse(localStorage.getItem('cardvault-collection')); });
async function open(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => { if (!localStorage.getItem('cardvault-collection')) localStorage.setItem('cardvault-collection', s); sessionStorage.setItem('cardvault-vault-splash-seen', '1'); }, raw);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  return { ctx, page, errs };
}
async function go(page, hash, ms = 6000) { await page.goto(BASE + hash); await page.waitForTimeout(ms); await page.locator('.vault-splash').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined); }
const headerCheck = (page) => page.evaluate(() => { const n = document.querySelector('.vault-sub-title'); if (!n) return null; return { text: n.innerText, clipped: n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1 }; });
const chips = (page) => page.evaluate(() => [...document.querySelectorAll('.set-rarity-chips')].map((g) => [...g.querySelectorAll('button')].map((b) => b.innerText + (b.classList.contains('on') ? '*' : '')).join(' ')));
const scrollToChips = (page) => page.evaluate(() => { const g = document.querySelector('.set-rarity-chips'); if (g) g.scrollIntoView({ block: 'center' }); });

for (const [w, h] of [[360, 800], [412, 915]]) {
  const tag = w + 'x' + h;
  const R = results[tag] = {};
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/card/Trirealm%20Rift%20Blaze?code=GLVI-EN034', 8000);
    R.before = blaze(await stored(page));
    R.chipsBefore = await chips(page);
    await scrollToChips(page); await page.waitForTimeout(800);
    await page.screenshot({ path: out + '/' + tag + '_blaze_before.png' });
    await page.locator('.set-rarity-chips button', { hasText: 'Super Rare' }).first().click(); await page.waitForTimeout(1800);
    R.after = blaze(await stored(page));
    R.chipsAfter = await chips(page);
    await scrollToChips(page); await page.waitForTimeout(800);
    await page.screenshot({ path: out + '/' + tag + '_blaze_after.png' });
    await page.reload(); await page.waitForTimeout(8000);
    R.afterReload = blaze(await stored(page));
    R.chipsAfterReload = await chips(page);
    R.chipTextClipped = await page.evaluate(() => [...document.querySelectorAll('.set-rarity-chips button')].some((b) => b.scrollWidth > b.clientWidth + 1));
    await go(page, '#/c/glorious-victors', 8000);
    R.trunkPill = await page.locator('.trunk-card', { hasText: 'Trirealm Rift Blaze' }).locator('.trunk-rar-pill').innerText();
    R.errs = errs;
    await ctx.close();
  }
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/data', 6000);
    R.settingsHeader = await headerCheck(page);
    await page.screenshot({ path: out + '/' + tag + '_settings_header.png' });
    R.errsSettings = errs;
    await ctx.close();
  }
}
fs.writeFileSync(out + '/results.json', JSON.stringify(results, null, 2));
await browser.close();
fs.rmSync(profile, { recursive: true, force: true });
console.log(JSON.stringify(results, null, 1));
