import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findEocd, unzip, unzipSync } from '../src/lib/fflate-unzip';
import { readFiles } from '../src/lib/files';
import { importSheets } from '../src/lib/importer';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

describe('pako-backed unzip (fflate stand-in)', () => {
  it('reads deflate entries and honors filter', () => {
    const z = new Uint8Array(fixture('tiny-deflate.zip'));
    const all = unzipSync(z);
    expect(new TextDecoder().decode(all['xl/workbook.xml'])).toBe('<ok/>');
    expect(Array.from(all['xl/media/a.png'])).toEqual([1, 2, 3, 4, 5]);
    const filtered = unzipSync(z, { filter: (f) => f.name.endsWith('.xml') });
    expect(Object.keys(filtered).sort()).toEqual(['xl/workbook.xml']);
    expect(findEocd(z)).toBeGreaterThan(0);
  });

  it('reads store-only archives and the async unzip API', async () => {
    const z = new Uint8Array(fixture('tiny-store.zip'));
    const files = unzipSync(z);
    expect(new TextDecoder().decode(files['hello.txt'])).toBe('hi');
    const asyncFiles = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
      unzip(z, (err, out) => { if (err || !out) reject(err); else resolve(out); });
    });
    expect(new TextDecoder().decode(asyncFiles['hello.txt'])).toBe('hi');
  });

  it('unpacks the sample .xlsx the same way a desktop import would', async () => {
    const buf = fixture('qa-demo.xlsx');
    const file = new File([new Uint8Array(buf)], 'qa-demo.xlsx');
    const sheets = await readFiles([file]);
    expect(sheets.length).toBe(2);
    const res = importSheets(sheets);
    const totals = res.collections.map((c) => ({
      name: c.name,
      cards: c.cards.length,
      owned: c.cards.filter((x) => x.owned).length,
    }));
    const cards = totals.reduce((n, t) => n + t.cards, 0);
    const owned = totals.reduce((n, t) => n + t.owned, 0);
    expect(cards).toBe(25);
    expect(owned).toBeGreaterThan(0);
    expect(res.collections.length).toBe(2);
  });
});

const realPath = process.env.CARDVAULT_EXPORT;
describe.skipIf(!realPath)('real collection export via the browser readFiles path', () => {
  it('imports the expected card and owned totals', async () => {
    const buf = readFileSync(realPath!);
    const file = new File([new Uint8Array(buf)], 'collection-export.xlsx');
    const res = importSheets(await readFiles([file]));
    const cards = res.collections.reduce((n, c) => n + c.cards.length, 0);
    const owned = res.collections.reduce((n, c) => n + c.cards.filter((x) => x.owned).length, 0);
    expect(cards).toBe(3105);
    expect(owned).toBe(506);
  }, 60000);
});
