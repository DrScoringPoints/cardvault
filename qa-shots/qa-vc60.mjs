// vc60 QA: three Beat vc59 fix-first text cutoffs, at 360x800 and 412x915, plus other collections.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const OUT = '/workspace/card-collection-app/qa-shots/vc60';
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.CV_URL || 'http://localhost:4196/';
const raw = JSON.parse(fs.readFileSync('/workspace/card-hunt/cardvault-collection.json', 'utf8'));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

async function open(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript((s) => { if (!localStorage.getItem('cardvault-collection')) localStorage.setItem('cardvault-collection', s); }, JSON.stringify(raw));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  return { ctx, page };
}

// Measure each label: clipped if its text paints wider than its box (horizontal) or taller (vertical clamp),
// and count visual lines from the text range rects.

// The vault splash covers the page for a few seconds on first load; wait until it is gone before any screenshot.
async function splashGone(page) {
  await page.waitForFunction(() => !document.querySelector('.vault-splash'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(400);
}

const measure = (page, sel) => page.evaluate((sel) => {
  return [...document.querySelectorAll(sel)].map((el) => {
    const cs = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0);
    const tops = new Set(rects.map((r) => Math.round(r.top)));
    const box = el.getBoundingClientRect();
    const parent = el.parentElement.getBoundingClientRect();
    const textRight = Math.max(...rects.map((r) => r.right), box.left);
    const textLeft = Math.min(...rects.map((r) => r.left), box.right);
    return {
      text: el.textContent.trim(),
      lines: tops.size,
      ellipsis: cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap',
      hClip: el.scrollWidth > el.clientWidth + 1 && cs.overflow !== 'visible',
      vClip: el.scrollHeight > el.clientHeight + 1,
      spillsBox: textRight > parent.right + 1 || textLeft < parent.left - 1,
      w: Math.round(box.width),
    };
  });
}, sel);

const headerLines = (page) => page.evaluate(() => {
  const h = document.querySelector('h1.title') || document.querySelector('h1, h2.az-title, .title');
  if (!h) return { text: null, missing: true, right: 0, vw: document.documentElement.clientWidth };
  const keep = h.querySelector('.title-keep');
  const linesOf = (el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size; };
  const hr = h.getBoundingClientRect();
  return { text: h.textContent, titleLines: linesOf(h), keep: keep ? keep.textContent : null, keepLines: keep ? linesOf(keep) : null, right: Math.round(hr.right), vw: document.documentElement.clientWidth, hClip: h.scrollWidth > h.clientWidth + 1 };
});

for (const [w, h] of [[360, 800], [412, 915]]) {
  const tag = w + 'x' + h;
  // 1. All Printings tiles on the card page
  {
    const { ctx, page } = await open(w, h);
    await page.goto(BASE + '#/card/' + encodeURIComponent('Spirit with Eyes of Blue'));
    await page.waitForSelector('.printing-tile-code');
    await page.waitForTimeout(2500);
    const grid = page.locator('.all-printings-grid').first();
    await grid.scrollIntoViewIfNeeded();
    await splashGone(page);
    await grid.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const m = await measure(page, '.printing-tile-code');
    const bad = m.filter((x) => x.ellipsis || x.hClip || x.vClip || x.spillsBox);
    check(tag + ' All Printings: every set code fully shown', m.length > 0 && bad.length === 0, JSON.stringify(m));
    await page.locator('.all-printings').first().screenshot({ path: OUT + '/' + tag + '_all-printings-spirit.png' });
    // another card with more printings
    await page.goto(BASE + '#/card/' + encodeURIComponent('Blue-Eyes White Dragon'));
    await page.waitForSelector('.printing-tile-code', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(3000);
    if (await page.locator('.printing-tile-code').count()) {
      await page.locator('.all-printings-grid').first().scrollIntoViewIfNeeded();
      await splashGone(page);
      await page.locator('.all-printings-grid').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      const m2 = await measure(page, '.printing-tile-code');
      const bad2 = m2.filter((x) => x.ellipsis || x.hClip || x.vClip || x.spillsBox);
      check(tag + ' All Printings (Blue-Eyes White Dragon): every set code fully shown', bad2.length === 0, JSON.stringify({ n: m2.length, codes: m2.map((x) => x.text + (x.lines > 1 ? '(' + x.lines + 'L)' : '')), bad: bad2 }));
      await page.locator('.all-printings').first().screenshot({ path: OUT + '/' + tag + '_all-printings-blue-eyes.png' });
    } else check(tag + ' All Printings (Blue-Eyes White Dragon) tiles present', false);
    await ctx.close();
  }
  // 2 + 3. A-Z search pocket + header
  {
    const { ctx, page } = await open(w, h);
    await page.goto(BASE + '#/c/special-binder-a-z');
    await page.waitForSelector('.az-clean-search');
    await page.waitForTimeout(2000);
    await splashGone(page);
    const hd = await headerLines(page);
    check(tag + ' A-Z header: "(A-Z)" kept together', hd.keep === '(A-Z)' && hd.keepLines === 1 && hd.right <= hd.vw && !hd.hClip, JSON.stringify(hd));
    await page.screenshot({ path: OUT + '/' + tag + '_az-header.png' });
    await page.locator('.az-clean-search').fill('Spirit with Eyes');
    await page.waitForTimeout(1500);
    const grid = page.locator('.trunk-grid').first();
    await grid.scrollIntoViewIfNeeded();
    await splashGone(page);
    await grid.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    const m = await measure(page, '.trunk-card-name');
    const sp = m.find((x) => /Spirit with Eyes/.test(x.text));
    check(tag + ' A-Z pocket: "Spirit with Eyes of Blue" fully shown', !!sp && sp.text === 'Spirit with Eyes of Blue' && !sp.ellipsis && !sp.hClip && !sp.vClip && !sp.spillsBox && sp.lines <= 2, JSON.stringify(sp));
    await page.screenshot({ path: OUT + '/' + tag + '_az-spirit-search.png' });
    // A-Z All view, many pockets
    await page.locator('.az-clean-search').fill('');
    const allChip = page.locator('.az-clean-status button', { hasText: 'All' });
    if (await allChip.count()) await allChip.first().click();
    await page.waitForTimeout(1500);
    await splashGone(page);
    const mAll = await measure(page, '.trunk-card-name');
    const badAll = mAll.filter((x) => x.ellipsis || x.hClip || x.vClip || x.spillsBox);
    check(tag + ' A-Z All view: pocket names fully shown (no ellipsis, no clipping)', mAll.length > 0 && badAll.length === 0, JSON.stringify({ n: mAll.length, clamped: mAll.filter((x) => x.vClip).map((x) => x.text), bad: badAll.slice(0, 8) }));
    await page.screenshot({ path: OUT + '/' + tag + '_az-all-grid.png' });
    await ctx.close();
  }
  // Other collections: set trunks + Personal Binder
  for (const id of ['duelists-advance', 'legend-of-blue-eyes-white-dragon', 'personal-binder']) {
    const { ctx, page } = await open(w, h);
    await page.goto(BASE + '#/c/' + id);
    await page.waitForTimeout(3500);
    await splashGone(page);
    const hd = await headerLines(page);
    check(tag + ' ' + id + ' header fits', hd.right <= hd.vw && !hd.hClip, JSON.stringify(hd));
    const n = await page.locator('.trunk-card-name').count();
    if (n) {
      const m = await measure(page, '.trunk-card-name');
      const bad = m.filter((x) => x.ellipsis || x.hClip || x.vClip || x.spillsBox);
      check(tag + ' ' + id + ': trunk pocket names fully shown (no ellipsis, no clipping)', bad.length === 0, JSON.stringify({ n: m.length, clamped: m.filter((x) => x.vClip).map((x) => x.text), bad: bad.slice(0, 8) }));
      await page.locator('.trunk-grid').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
    }
    await page.screenshot({ path: OUT + '/' + tag + '_' + id + '.png' });
    await ctx.close();
  }
}
await browser.close();
const bad = results.filter((r) => !r.ok).length;
console.log('RESULT ' + (results.length - bad) + '/' + results.length + ' passed');
fs.writeFileSync(OUT + '/results.json', JSON.stringify(results, null, 2));
process.exit(bad ? 1 : 0);
