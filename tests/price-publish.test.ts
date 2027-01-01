import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { decodeHistory, encodeHistory } from '../scripts/price-history-codec.mjs';
// @ts-expect-error plain .mjs module shared with the snapshot script
import { addDay, assertHistoryPreserved } from '../scripts/price-history.mjs';

function snapshot(day: string, prices: number[] = [10, 20, 30]) {
  return {
    fetchedAt: day + 'T21:00:00.000Z',
    tcgcsvUpdated: day + 'T20:00:00+0000',
    format: 3,
    groups: {
      '1': {
        code: 'LOB',
        printings: [
          [1, { number: 'LOB-001', rarity: 'Ultra Rare', price: prices[0], price1st: 100, priceLe: null }],
          [2, { number: 'LOB-002', rarity: 'Common', price: prices[1], price1st: null, priceLe: null }],
          [3, { number: 'PROMO', rarity: 'Secret Rare', price: null, price1st: null, priceLe: prices[2] }],
        ] as Array<[number, { number: string; rarity: string; price: number | null; price1st: number | null; priceLe: number | null }]>,
      },
    },
    history: undefined as any,
  };
}

function history() {
  const a = snapshot('2026-12-29');
  a.history = addDay(undefined, a, '2026-12-29');
  const b = snapshot('2026-12-30', [11, 20, 30]);
  b.history = addDay(a.history, b, '2026-12-30');
  return { a, b };
}

describe('publishing price history', () => {
  it('compacts history losslessly, including lost prices, and reads the old format', () => {
    const { b } = history();
    const c = snapshot('2026-12-31');
    c.groups['1'].printings[1][1].price = null;
    c.groups['1'].printings[1][1].price1st = 25;
    c.history = addDay(b.history, c, '2026-12-31');
    const packed = encodeHistory(c.history);
    expect(packed.v).toBe(2);
    expect(decodeHistory(packed)).toEqual(c.history);
    expect(decodeHistory(b.history)).toEqual(b.history);
    assertHistoryPreserved(b, { ...c, history: packed });
    expect(addDay(packed, c, '2027-01-01')).toEqual(addDay(c.history, c, '2027-01-01'));
  });

  it('accepts the first run without live history and the normal 90-day trim', () => {
    const { a, b } = history();
    assertHistoryPreserved(snapshot('2026-12-19'), a);
    const later = snapshot('2027-03-29');
    later.history = addDay(b.history, later, '2027-03-29');
    expect(later.history.days).toEqual(['2026-12-30', '2027-03-29']);
    assertHistoryPreserved(b, later);
  });

  it('rejects lost days, lost series, changed old prices and invalid history', () => {
    const { b } = history();
    const c = snapshot('2026-12-31');
    c.history = addDay(b.history, c, '2026-12-31');

    const missing = { ...c, history: undefined };
    expect(() => assertHistoryPreserved(b, missing)).toThrow(/missing history/);

    const short = structuredClone(c);
    short.history = addDay(undefined, short, '2026-12-31');
    expect(() => assertHistoryPreserved(b, short)).toThrow(/lost days/);

    const key = 'LOB-001|ultrarare|u';
    const lost = structuredClone(c);
    delete lost.history.series[key];
    expect(() => assertHistoryPreserved(b, lost)).toThrow(/changed or lost/);

    const changed = structuredClone(c);
    changed.history.series[key][1] = 99;
    expect(() => assertHistoryPreserved(b, changed)).toThrow(/changed or lost/);

    expect(() => decodeHistory({ v: 2, days: ['2026-12-29'], kinds: [], data: {} })).toThrow();
    expect(() => decodeHistory({ v: 99, days: ['2026-12-29'], series: {} })).toThrow();
  });

  it('queues website pushes and daily prices together without cancelling runs', () => {
    for (const name of ['daily-prices.yml', 'pages.yml']) {
      const text = fs.readFileSync(path.join('.github/workflows', name), 'utf8');
      expect(text).toMatch(/concurrency:\n  group: pages\n  cancel-in-progress: false\n  queue: max/);
      expect(text).toContain('npm run test:prices');
      expect(text).toContain('--save-live');
      expect(text).toContain('node scripts/price-publish.mjs dist/tcgcsv-prices.json');
      expect(text.indexOf('node scripts/price-publish.mjs')).toBeLessThan(text.indexOf('actions/upload-pages-artifact'));
    }
    const daily = fs.readFileSync('.github/workflows/daily-prices.yml', 'utf8');
    expect(daily).not.toMatch(/^\s*-?\s*run:\s*npm test\s*$/m);
    expect(daily).toContain("if: needs.build.outputs.changed == 'true'");
  });
});

describe('refresh script against a fake live site', () => {
  let server: http.Server;
  let base = '';
  let dir = '';
  let live = '';
  let liveStatus = 200;
  let gets = 0;

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cardvault-price-test-'));
    server = http.createServer((req, res) => {
      if (req.url === '/live') {
        gets++;
        res.writeHead(liveStatus);
        res.end(live);
      } else {
        res.writeHead(500);
        res.end('unexpected request');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    base = 'http://127.0.0.1:' + address.port;
    // Redirect TCGCSV to the fake server; every response other than the update marker is controlled below.
    fs.writeFileSync(path.join(dir, 'mock.mjs'), `
const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u === 'https://tcgcsv.com/last-updated.txt') {
    if (process.env.FAKE_TCG === 'fail') return new Response('failed', { status: 500 });
    return new Response('2026-12-30T20:00:00+0000');
  }
  if (u.startsWith(${JSON.stringify(base)} + '/')) return real(url, init);
  throw new Error('test blocked request: ' + u);
};
`);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  function run(extra: Record<string, string> = {}) {
    const out = path.join(dir, 'out.json');
    const gh = path.join(dir, 'github-output');
    fs.writeFileSync(gh, '');
    return new Promise<{ code: number; output: string; out: string; gh: string }>((resolve) => {
      execFile(process.execPath, ['scripts/refresh-reprint-prices.mjs', '--no-extras', '--out', out, '--save-live', path.join(dir, 'baseline.json')], {
        env: {
          ...process.env,
          NODE_OPTIONS: '--import=' + path.join(dir, 'mock.mjs'),
          CARDVAULT_PRICE_SOURCE: base + '/live',
          CARDVAULT_RETRY_MS: '1',
          CARDVAULT_HISTORY_GIT: 'off',
          GITHUB_OUTPUT: gh,
          GITHUB_STEP_SUMMARY: '',
          FAKE_TCG: '',
          ...extra,
        },
      }, (err, stdout, stderr) => {
        resolve({
          code: err ? Number((err as any).code ?? 1) : 0,
          output: stdout + stderr,
          out: fs.readFileSync(out, 'utf8'),
          gh: fs.readFileSync(gh, 'utf8'),
        });
      });
    });
  }

  function reset() {
    const { b } = history();
    live = JSON.stringify({ ...b, history: encodeHistory(b.history) });
    liveStatus = 200;
    gets = 0;
    fs.writeFileSync(path.join(dir, 'out.json'), 'original local file');
  }

  it('rebuilds an older price file even when TCGCSV has not changed', async () => {
    reset();
    const r = await run();
    expect(r.code).toBe(1);
    expect(r.output).toContain('test blocked request: https://tcgcsv.com/tcgplayer/2/groups');
    expect(r.out).toBe('original local file');
  });

  it('succeeds without changing prices when nothing is new', async () => {
    reset();
    live = JSON.stringify({ ...JSON.parse(live), priceMappingVersion: 2, groupHistoryVersion: 1 });
    const r = await run();
    expect(r.code, r.output).toBe(0);
    expect(r.gh).toBe('changed=false\n');
    expect(JSON.parse(r.out)).toEqual(JSON.parse(live));
  });

  it('adds per-group history once without downloading unchanged prices again', async () => {
    reset();
    const before = { ...JSON.parse(live), priceMappingVersion: 2 };
    const firstGroup = Object.keys(before.groups)[0];
    const sample = before.groups[firstGroup].printings[0];
    before.groups['999999'] = { printings: [[sample[0], { ...sample[1], price: 123.45 }]] };
    live = JSON.stringify(before);
    const r = await run();
    expect(r.code, r.output).toBe(0);
    expect(r.gh).toBe('changed=true\n');
    const out = JSON.parse(r.out);
    expect(out.groupHistoryVersion).toBe(1);
    expect(out.groups).toEqual(before.groups);
    const decoded = decodeHistory(out.history);
    assertHistoryPreserved(before, out);
    const key = Object.keys(decoded.series).find((k) => k.endsWith('|u@999999'));
    expect(key).toBeDefined();
    expect(decoded.series[key!].slice(-1)[0]).toBe(123.45);
    live = r.out;
    const again = await run();
    expect(again.code, again.output).toBe(0);
    expect(again.gh).toBe('changed=false\n');
    expect(JSON.parse(again.out)).toEqual(out);
  });

  it('retries an unreachable live file, then fails without falling back', async () => {
    reset();
    liveStatus = 503;
    const r = await run();
    expect(r.code).toBe(1);
    expect(gets).toBe(4);
    expect(r.out).toBe('original local file');
    expect(r.gh).toBe('');
  });

  it('fails on an invalid live file', async () => {
    reset();
    live = '{"groups":{}}';
    const r = await run();
    expect(r.code).toBe(1);
    expect(r.out).toBe('original local file');
  });

  it('fails when TCGCSV fails', async () => {
    reset();
    const r = await run({ FAKE_TCG: 'fail' });
    expect(r.code).toBe(1);
    expect(r.out).toBe('original local file');
    expect(r.gh).toBe('');
  });
});
