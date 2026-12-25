
import { chromium } from '/workspace/duelists-row/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const raw = fs.readFileSync('/workspace/cv-vc62-data/collection.json', 'utf8');
const out = '/workspace/card-collection-app/qa-shots/vc63';
fs.mkdirSync(out, { recursive: true });
const BASE = 'http://127.0.0.1:4263/';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = {};
async function open(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => { if (!localStorage.getItem('cardvault-collection')) localStorage.setItem('cardvault-collection', s); sessionStorage.setItem('cardvault-vault-splash-seen', '1'); }, raw);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  return { ctx, page, errs };
}
async function go(page, hash, ms = 6000) { await page.goto(BASE + hash); await page.waitForTimeout(ms); await page.locator('.vault-splash').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined); }
const stored = (page) => page.evaluate(async () => { const db = await new Promise((res, rej) => { const r = indexedDB.open('cardvault'); r.onsuccess = () => res(r.result); r.onerror = rej; }); const v = await new Promise((res) => { const tx = db.transaction('kv').objectStore('kv').get('collection'); tx.onsuccess = () => res(tx.result); }); return v && v.collections ? v : JSON.parse(localStorage.getItem('cardvault-collection')); });
const pbInfo = (d) => { const pb = d.collections.find((c) => c.id === 'personal-binder'); return { rows: pb.cards.length, owned: pb.cards.filter((c) => c.owned).length, removed: (pb.removed || []).length }; };
const headerCheck = (page) => page.evaluate(() => { const n = document.querySelector('.vault-sub-title'); if (!n) return null; return { text: n.innerText, clipped: n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1 }; });

for (const [w, h] of [[360, 800], [412, 915]]) {
  const tag = w + 'x' + h;
  const R = results[tag] = {};
  // Personal binder remove
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/c/personal-binder', 7000);
    R.pbBefore = pbInfo(await stored(page));
    R.pbHeaderText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300));
    // open first owned card
    const views = await page.evaluate(() => [...document.querySelectorAll('.seg button')].map((b) => b.innerText));
    R.views = views;
    const tile = page.locator('.trunk-card').first();
    R.targetTile = await tile.locator('.trunk-card-name').innerText().catch(() => '');
    await tile.click(); await page.waitForTimeout(5000);
    R.cardPage = page.url();
    const unmark = async () => {
      const boxes = page.locator('.check-label', { hasText: 'Personal Binder' });
      const n = await boxes.count();
      for (let i = 0; i < n; i++) { const b = boxes.nth(i).locator('button.check.on'); if (await b.count()) { await b.first().click(); return true; } }
      return false;
    };
    R.unmarkFound = await unmark();
    await page.waitForTimeout(1200);
    R.confirmVisible = await page.locator('.pb-remove').count();
    R.confirmText = R.confirmVisible ? await page.locator('.pb-remove').innerText() : '';
    R.confirmImg = R.confirmVisible ? await page.evaluate(() => { const i = document.querySelector('.pb-remove img'); return i ? { src: i.currentSrc.slice(0, 90), w: i.naturalWidth, shown: i.getBoundingClientRect().width } : null; }) : null;
    R.confirmButtons = R.confirmVisible ? await page.evaluate(() => [...document.querySelectorAll('.pb-remove button')].map((b) => { const r = b.getBoundingClientRect(); return { t: b.innerText, clipped: b.scrollWidth > b.clientWidth + 1, h: Math.round(r.height), right: Math.round(r.right), vw: innerWidth }; })) : [];
    await page.screenshot({ path: out + '/' + tag + '_personal_remove_confirm.png' });
    // Keep
    await page.locator('.pb-remove-keep').click(); await page.waitForTimeout(1000);
    R.afterKeep = pbInfo(await stored(page));
    R.confirmGoneAfterKeep = (await page.locator('.pb-remove').count()) === 0;
    // ask again and Remove
    await unmark();
    await page.waitForTimeout(1000);
    const target = await page.locator('.pb-remove-name').innerText();
    R.removedName = target;
    await page.locator('.pb-remove-yes').click(); await page.waitForTimeout(2500);
    R.afterRemove = pbInfo(await stored(page));
    const d = await stored(page); const pb = d.collections.find((c) => c.id === 'personal-binder');
    R.removedStillListed = pb.cards.some((c) => c.name === target);
    R.removedTombstone = (pb.removed || []).filter((r) => r.key.includes(target.toLowerCase()));
    await go(page, '#/c/personal-binder', 5000);
    R.pbAfterText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300));
    R.nameVisibleAfterRemove = await page.evaluate((t) => document.body.innerText.includes(t), target);
    await page.screenshot({ path: out + '/' + tag + '_personal_after_remove.png' });
    await page.reload(); await page.waitForTimeout(7000);
    R.afterReload = pbInfo(await stored(page));
    const d2 = await stored(page); R.removedBackAfterReload = d2.collections.find((c) => c.id === 'personal-binder').cards.some((c) => c.name === target);
    R.errs = errs;
    await ctx.close();
  }
  // scanner
  {
    const { ctx, page, errs } = await open(w, h);
    await go(page, '#/search', 6000);
    const input = page.locator('input[type=search]').last();
    await input.fill('Early Palm Gets the Win'); await page.waitForTimeout(3500);
    R.scannerHeader = await headerCheck(page);
    const lists = await page.evaluate(() => { const secs = [...document.querySelectorAll('section.group')]; const s = secs.find((x) => /In your collection/.test(x.querySelector('h2')?.innerText || '')); return s ? [...s.querySelectorAll('.row-name')].map((n) => n.innerText) : null; });
    R.inYourCollection = lists;
    const row = page.locator('section.group', { hasText: 'In your collection' }).first();
    await row.scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(800);
    await page.screenshot({ path: out + '/' + tag + '_scanner_in_your_collection.png' });
    await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(500);
    await page.screenshot({ path: out + '/' + tag + '_scanner_header.png' });
    R.errs = errs;
    await ctx.close();
  }
  // other headers
  {
    const { ctx, page } = await open(w, h);
    R.headers = {};
    const seed = JSON.parse(raw);
    const routes = ['#/collections', '#/top25', '#/portfolio', '#/binders', '#/shop-hunt', '#/wishlist', '#/needs', '#/boxcheck', '#/search', '#/card/Dark%20Magician', '#/data', '#/c/personal-binder', '#/c/special-binder-a-z'];
    for (const rt of routes) { await go(page, rt, 3500); R.headers[rt] = await headerCheck(page); }
    await ctx.close();
  }
  // portfolio
  {
    const { ctx, page } = await open(w, h);
    await go(page, '#/portfolio', 12000);
    R.portfolio = await page.evaluate(() => (document.body.innerText.match(/TOTAL VAULT VALUE\s*\$[\d,.]+\s*[\d,]+ unique · [\d,]+ copies/) || [''])[0].replace(/\s+/g, ' '));
    await page.screenshot({ path: out + '/' + tag + '_portfolio.png' });
    await ctx.close();
  }
  // MAMO / JUSH
  {
    const { ctx, page } = await open(w, h);
    await go(page, '#/collections', 7000);
    const d = await stored(page);
    const a = d.collections.find((c) => c.id === 'special-binder-a-z');
    const j = d.collections.find((c) => c.id === 'justice-hunters');
    R.data = { cols: d.collections.length, owned: d.collections.reduce((n, c) => n + c.cards.filter((x) => x.owned).length, 0), az: a.cards.length, azOwned: a.cards.filter((c) => c.owned).length, jush: j.cards.length, jushNew: j.cards.filter((c) => /Lukias|Izuna/.test(c.name)).map((c) => c.number + ' ' + c.name + ' owned=' + c.owned) };
    await go(page, '#/c/justice-hunters', 9000);
    R.jushText = await page.evaluate(() => { const t = document.body.innerText; return { lukias: /Dracotail Lukias/.test(t), izuna: /K9-17 Izuna/.test(t), head: t.replace(/\s+/g, ' ').slice(0, 260) }; });
    await ctx.close();
  }
}
fs.writeFileSync(out + '/results.json', JSON.stringify(results, null, 2));
await browser.close();
console.log(JSON.stringify(results, null, 1));
