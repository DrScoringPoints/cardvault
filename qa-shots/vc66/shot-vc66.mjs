// vc66: custom binder tile names on Collections (Other & Custom, and My Started Sets when mixed with set tiles).
// Serves the unpacked vc66 APK www on 127.0.0.1:4268. Uses a copy of Devin's data seeded into a fresh browser profile.
import { chromium } from '/workspace/duelists-row/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
const raw = fs.readFileSync('/workspace/cv-vc64-data/collection.json', 'utf8');
const out = '/workspace/card-collection-app/qa-shots/vc66';
const NAMES = {
  short: 'Trade Binder',
  long: 'Devin Long Name Trade Binder For Extra Super Rare Upgrades',
  verylong: 'Devin Very Long Name Trade Binder For Extra Super Rare Upgrades And All My Extra Secret Rare Pulls From Glorious Victors Box',
  longword: 'Supercalifragilisticexpialidocious Binder',
};
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const results = {};
const measure = (page) => page.evaluate(() => {
  const grid = document.querySelector('.velvet-bay-paged')?.getBoundingClientRect();
  return {
    pager: document.querySelector('.vault-case-pager')?.innerText.replace(/\s+/g, ' ').trim(),
    tiles: [...document.querySelectorAll('.velvet-bay')].map((t) => {
      const r = t.getBoundingClientRect();
      const n = t.querySelector('.velvet-set-name');
      const nr = n.getBoundingClientRect();
      const cs = getComputedStyle(n);
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
      const custom = t.classList.contains('is-custom');
      // words split across lines? compare each word's rendered rects
      let splitWord = false;
      if (custom) {
        const tn = n.firstChild;
        if (tn && tn.nodeType === 3) {
          const text = tn.textContent; let i = 0;
          for (const word of text.split(' ')) {
            const start = text.indexOf(word, i); i = start + word.length;
            const rg = document.createRange(); rg.setStart(tn, start); rg.setEnd(tn, start + word.length);
            if (rg.getClientRects().length > 1) splitWord = true;
          }
        }
      }
      return {
        custom, label: t.getAttribute('aria-label'), x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
        name: custom ? n.innerText : undefined, nameW: custom ? +nr.width.toFixed(1) : undefined, fontPx: custom ? cs.fontSize : undefined,
        lines: custom ? Math.round(n.scrollHeight / lh) : undefined,
        nameFull: custom ? n.innerText.trim() === t.getAttribute('aria-label').replace(/ \(SET\), \d+ of \d+ owned$/, '') : undefined,
        overflowX: custom ? n.scrollWidth > n.clientWidth + 1 : undefined,
        clippedByTile: custom ? nr.bottom > r.bottom + 0.5 || nr.right > r.right + 0.5 || nr.left < r.left - 0.5 : undefined,
        belowGrid: grid ? r.bottom > grid.bottom + 1 : undefined,
        splitWord: custom ? splitWord : undefined,
      };
    }),
  };
});
for (const [w, h] of [[360, 800], [412, 915]]) {
  const tag = w + 'x' + h;
  const R = results[tag] = {};
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => { if (!localStorage.getItem('cardvault-collection')) localStorage.setItem('cardvault-collection', s); sessionStorage.setItem('cardvault-vault-splash-seen', '1'); }, raw);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const go = async (hash, ms = 7000) => { await page.goto('about:blank'); await page.goto('http://127.0.0.1:4268/' + hash); await page.waitForTimeout(ms); };
  const create = async (n) => {
    await go('#/binders');
    await page.locator('.vault-brass-tab', { hasText: 'TRUNKS' }).click(); await page.waitForTimeout(1200);
    await page.locator('.vault-new-binder-big').click(); await page.waitForTimeout(700);
    await page.fill('#new-col-name', n);
    await page.locator('[role=dialog] button', { hasText: 'Create' }).click(); await page.waitForTimeout(2500);
  };
  // one binder at a time so each name is shot on its own, then all together
  for (const key of ['short', 'long']) {
    await create(NAMES[key]);
    await go('#/collections?era=other');
    R['other_' + key] = await measure(page);
    await page.screenshot({ path: out + '/' + tag + '_other_' + key + '.png' });
  }
  await create(NAMES.verylong);
  await create(NAMES.longword);
  await go('#/collections?era=other');
  R.other_all = await measure(page);
  await page.screenshot({ path: out + '/' + tag + '_other_all_names.png' });
  const lw = page.locator('.velvet-bay.is-custom', { hasText: 'Supercalifragilistic' });
  if (await lw.count()) { await lw.scrollIntoViewIfNeeded(); await page.screenshot({ path: out + '/' + tag + '_other_longword.png' }); }
  // Trunks > Custom Binders for comparison
  await go('#/binders');
  await page.locator('.vault-brass-tab', { hasText: 'TRUNKS' }).click(); await page.waitForTimeout(1200);
  await page.screenshot({ path: out + '/' + tag + '_trunks_custom_binders.png' });
  // add a card to one binder so it shows in My Started Sets next to set tiles
  await go('#/collections?era=other');
  await page.locator('.velvet-bay.is-custom', { hasText: 'Devin Long Name Trade Binder For Extra' }).first().click(); await page.waitForTimeout(3000);
  const add = page.locator('input[placeholder*="jinzo"]').first();
  R.addBox = await add.count();
  if (await add.count()) {
    await add.fill('Dark Magician'); await page.waitForTimeout(2500);
    const btn = page.locator('button', { hasText: /^\+?\s*Add$/ }).first();
    R.addBtn = await btn.count();
    if (await btn.count()) { await btn.click(); await page.waitForTimeout(2000); }
  }
  await go('#/collections?era=started');
  let pg = 1;
  for (;;) {
    const m = await measure(page);
    R['started_p' + pg] = m;
    await page.screenshot({ path: out + '/' + tag + '_started_p' + pg + '.png' });
    const mm = /PAGE (\d+) \/ (\d+)/.exec(m.pager || '');
    if (!mm || pg >= +mm[2]) break;
    await page.locator('[aria-label="Next page of sets"]').click(); await page.waitForTimeout(1200); pg++;
  }
  R.errs = errs;
  await ctx.close();
}
fs.writeFileSync(out + '/results.json', JSON.stringify(results, null, 2));
await browser.close();
for (const [tag, R] of Object.entries(results)) {
  for (const [k, v] of Object.entries(R)) {
    if (!v || !v.tiles) continue;
    const cs = v.tiles.filter((t) => t.custom);
    console.log(tag, k, v.pager, 'tiles', v.tiles.length, 'custom', cs.length);
    for (const t of cs) console.log('   ', JSON.stringify({ name: t.name, w: t.w, nameW: t.nameW, fontPx: t.fontPx, lines: t.lines, full: t.nameFull, overflowX: t.overflowX, clipped: t.clippedByTile, below: t.belowGrid, splitWord: t.splitWord }));
  }
  console.log(tag, 'addBox', R.addBox, 'addBtn', R.addBtn, 'errs', R.errs);
}
