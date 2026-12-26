import { chromium } from '/workspace/duelists-row/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const raw = fs.readFileSync('/workspace/cv-vc64-data/collection.json', 'utf8');
const out = '/workspace/card-collection-app/qa-shots/vc65';
fs.mkdirSync(out, { recursive: true });
const BASE = 'http://127.0.0.1:4265/';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = {};
const pick = (d, num) => { const c = d.collections.find((c) => c.id === 'glorious-victors'); return c.cards.filter((x) => x.number === num).map((x) => ({ owned: x.owned, rarity: x.rarity, ownedPrinting: x.ownedPrinting, basis: x.basis, addedAt: x.addedAt, extraLive: (x.extraOwned || []).filter((e) => !e.deleted).map((e) => e.ownedPrinting + (e.keepBoth ? ' (keepBoth)' : '')), extraTombs: (x.extraOwned || []).filter((e) => e.deleted).map((e) => e.ownedPrinting) })); };
const stored = (page) => page.evaluate(async () => { const db = await new Promise((res, rej) => { const r = indexedDB.open('cardvault'); r.onsuccess = () => res(r.result); r.onerror = rej; }); const v = await new Promise((res) => { const tx = db.transaction('kv').objectStore('kv').get('collection'); tx.onsuccess = () => res(tx.result); }); return v && v.collections ? v : JSON.parse(localStorage.getItem('cardvault-collection')); });
async function open(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => { if (!localStorage.getItem('cardvault-collection')) localStorage.setItem('cardvault-collection', s); sessionStorage.setItem('cardvault-vault-splash-seen', '1'); }, raw);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  return { ctx, page, errs };
}
async function go(page, hash, ms = 7000) { await page.goto(BASE + hash); await page.waitForTimeout(ms); await page.locator('.vault-splash').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined); }
const center = async (page, sel) => { await page.evaluate((s) => { const n = document.querySelector(s); if (n) n.scrollIntoView({ block: 'center' }); }, sel); await page.waitForTimeout(600); };
const ui = (page) => page.evaluate(() => ({
  hints: [...document.querySelectorAll('.rarity-stuck-hint')].map((n) => n.innerText + (n.scrollWidth > n.clientWidth + 1 ? ' [CLIPPED]' : '')),
  chips: [...document.querySelectorAll('.set-rarity-chips')].map((g) => [...g.querySelectorAll('button')].map((b) => b.innerText + (b.classList.contains('on') ? '*' : '')).join(' ')),
  keepOnly: [...document.querySelectorAll('.keep-only-btn')].map((b) => b.innerText + ' @ ' + (b.closest('.scan-panel') ? 'scan' : b.closest('.selected-printing') ? 'tile' : 'other') + (b.scrollWidth > b.clientWidth + 1 ? ' [CLIPPED]' : '')),
  scanRows: [...document.querySelectorAll('.scan-panel .printing-mark')].map((m) => m.closest('.row').innerText.replace(/\s+/g, ' ').trim()),
  overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
}));
const toastInfo = (page) => page.evaluate(() => {
  const t = document.querySelector('.scan-toast'); if (!t) return null;
  const r = t.getBoundingClientRect(); const tx = t.querySelector('.scan-toast-text');
  const lh = parseFloat(getComputedStyle(tx).lineHeight) || 18;
  const fields = [...document.querySelectorAll('input, select, label, .owned-detail, .extra-owned')].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0; });
  const overlaps = fields.filter((n) => { const b = n.getBoundingClientRect(); return !(b.right < r.left || b.left > r.right || b.bottom < r.top || b.top > r.bottom); }).map((n) => (n.getAttribute('aria-label') || n.innerText || n.tagName).slice(0, 40));
  return { text: tx.innerText, left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: window.innerWidth, textLines: Math.round(tx.getBoundingClientRect().height / lh), overlapsFields: overlaps };
});
async function tileSelect(page, code, shortRar) {
  for (const t of await page.$$('.printing-tile')) { const tx = await t.evaluate((n) => n.innerText.replace(/\s+/g, ' ')); if (tx.includes(code) && tx.split(' ').includes(shortRar)) { await t.evaluate((n) => n.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300); await t.click(); await page.waitForTimeout(1500); return true; } }
  return false;
}

for (const [w, h] of [[360, 800], [412, 915]]) {
  const tag = w + 'x' + h;
  const R = results[tag] = {};
  // 1. stuck row hint on the card page, then one tap on Super Rare
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/card/Trirealm%20Rift%20Blaze?code=GLVI-EN034', 8000);
    R.hint_before = { data: pick(await stored(page), 'GLVI-EN034'), ui: await ui(page) };
    await center(page, '.rarity-stuck-hint');
    await page.screenshot({ path: out + '/' + tag + '_stuck_hint.png' });
    await page.locator('.set-rarity-chips button', { hasText: 'Super Rare' }).first().click(); await page.waitForTimeout(1800);
    R.hint_afterTap = { data: pick(await stored(page), 'GLVI-EN034'), ui: await ui(page) };
    await center(page, '.set-rarity-chips');
    await page.screenshot({ path: out + '/' + tag + '_after_one_tap.png' });
    await page.reload(); await page.waitForTimeout(8000);
    R.hint_afterReload = pick(await stored(page), 'GLVI-EN034');
    R.errs1 = errs; await ctx.close();
  }
  // 2. scanner Keep only this one
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/card/Trirealm%20Rift%20Blaze?code=GLVI-EN034&scan=GLVI-EN034', 8000);
    R.scan_before = { data: pick(await stored(page), 'GLVI-EN034'), ui: await ui(page) };
    await center(page, '.scan-panel .keep-only-btn');
    await page.screenshot({ path: out + '/' + tag + '_scanner_keep_only.png' });
    const btns = page.locator('.scan-panel .row', { hasText: 'Super Rare' }).locator('.keep-only-btn');
    R.scan_srButtons = await btns.count();
    await btns.first().click(); await page.waitForTimeout(1200);
    R.scan_toast = await toastInfo(page);
    await page.screenshot({ path: out + '/' + tag + '_scanner_keep_only_toast.png' });
    await page.waitForTimeout(1200);
    R.scan_after = { data: pick(await stored(page), 'GLVI-EN034'), ui: await ui(page) };
    await center(page, '.scan-panel');
    await page.screenshot({ path: out + '/' + tag + '_scanner_after.png' });
    await page.reload(); await page.waitForTimeout(8000);
    R.scan_afterReload = pick(await stored(page), 'GLVI-EN034');
    R.errs2 = errs; await ctx.close();
  }
  // 3. All Printings tile Keep only this one (Rare tile)
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/card/Trirealm%20Rift%20Blaze?code=GLVI-EN034', 8000);
    R.tile_selected = await tileSelect(page, 'GLVI-EN034', 'R');
    R.tile_before = { data: pick(await stored(page), 'GLVI-EN034'), ui: await ui(page), panel: await page.locator('.selected-printing').innerText().catch(() => null) };
    await center(page, '.selected-printing');
    await page.screenshot({ path: out + '/' + tag + '_tile_keep_only.png' });
    await page.locator('.selected-printing .keep-only-btn').first().click(); await page.waitForTimeout(1800);
    R.tile_after = { data: pick(await stored(page), 'GLVI-EN034'), ui: await ui(page), panel: await page.locator('.selected-printing').innerText().catch(() => null) };
    await center(page, '.selected-printing');
    await page.screenshot({ path: out + '/' + tag + '_tile_after.png' });
    await page.reload(); await page.waitForTimeout(8000);
    R.tile_afterReload = pick(await stored(page), 'GLVI-EN034');
    R.errs3 = errs; await ctx.close();
  }
  // 4. scanner "I have this" switch toast on GLVI-EN002 (Rare -> Super Rare)
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/card/Zenet%20Revelator%20Amenhotep?code=GLVI-EN002&scan=GLVI-EN002', 8000);
    const rows = await page.$$('.scan-panel .row');
    for (const r of rows) { const txt = await r.evaluate((n) => n.innerText); const btn = await r.$('button'); const bt = btn ? await btn.evaluate((n) => n.innerText) : ''; if (/I have this/.test(bt) && txt.includes('Super Rare')) { await btn.evaluate((n) => n.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300); await btn.click(); break; } }
    await page.waitForTimeout(1200);
    R.switch_toast = await toastInfo(page);
    R.switch_data = pick(await stored(page), 'GLVI-EN002');
    await page.screenshot({ path: out + '/' + tag + '_switch_toast.png', fullPage: false });
    // other toasts: add a copy (tap owned rarity again is not possible from scan? use Rare "I have this" after switching back)
    R.errs4 = errs; await ctx.close();
  }
  // 5. other toasts: first mark "Added ..." on an unowned card, and Keep both hint rows
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/card/Zenet%20Revelator%20Amenhotep?code=GLVI-EN002', 8000);
    // Keep both on GLVI-EN002: no hint expected
    await page.locator('.keep-both-chips button', { hasText: 'Super Rare' }).first().click(); await page.waitForTimeout(1800);
    R.keepBoth = { data: pick(await stored(page), 'GLVI-EN002'), ui: await ui(page) };
    await center(page, '.set-rarity-chips');
    await page.screenshot({ path: out + '/' + tag + '_keepboth_no_hint.png' });
    R.errs5 = errs; await ctx.close();
  }
}
fs.writeFileSync(out + '/results.json', JSON.stringify(results, null, 2));
await browser.close();
console.log(JSON.stringify(results, null, 1));
