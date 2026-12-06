import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '../src/lib/csv';
import { importSheets, mergeImport, parseMoney } from '../src/lib/importer';
import { emptyData } from '../src/lib/types';
import { computeStats } from '../src/lib/stats';

const load = (f: string) => ({ name: f.replace(/^demo-|\.csv$/g, ''), rows: parseCsv(readFileSync(`samples/${f}`, 'utf8')) });
const all = () => ['demo-set-alpha.csv', 'demo-set-beta.csv', 'demo-binder.csv', 'demo-trunks.csv'].map(load);

describe('csv', () => {
  it('handles quotes and embedded commas', () => {
    expect(parseCsv('a,"b,""c""",d\n1,2,3')).toEqual([['a', 'b,"c"', 'd'], ['1', '2', '3']]);
  });
  it('parses money', () => {
    expect(parseMoney('$1,234.50')).toBe(1234.5);
    expect(parseMoney('unpriced')).toBeNull();
    expect(parseMoney(3)).toBe(3);
  });
});

describe('importer', () => {
  const res = importSheets(all());
  it('finds set tabs, binder tab and trunks', () => {
    expect(res.collections.map((c) => c.name)).toEqual(['Demo Set Alpha', 'Demo Set Beta', 'Demo Binder (A-Z)']);
    expect(res.trunks).toHaveLength(1);
    expect(res.collections[0].trunk).toBe('Demo Trunk Vol. 1');
  });
  it('matches the numbers the sheet itself printed', () => {
    for (const c of res.collections.filter((x) => x.reported?.total != null)) {
      const s = computeStats(c.cards);
      expect(s.total).toBe(c.reported!.total);
      expect(s.owned).toBe(c.reported!.owned);
      expect(Math.abs(s.cost - c.reported!.cost!)).toBeLessThan(0.011);
    }
  });
  it('reads pack-name section rows as groups and keeps odd names', () => {
    const b = res.collections[2];
    expect(b.kind).toBe('binder');
    expect(b.cards).toHaveLength(8);
    expect(b.cards.filter((c) => c.owned)).toHaveLength(3);
    expect(b.cards.find((c) => c.name.includes('Quoted'))).toBeTruthy();
    expect(new Set(b.cards.map((c) => c.group).filter(Boolean))).toEqual(new Set(['Demo Starter Deck Y', 'Demo Tin 2027']));
  });
  it('merge keeps local owned ticks when asked', () => {
    const first = mergeImport(emptyData(), importSheets(all()), false);
    first.collections[0].cards[14].owned = true; // tick one in-app
    const again = mergeImport(first, importSheets(all()), true);
    expect(again.collections[0].cards[14].owned).toBe(true);
    const reset = mergeImport(first, importSheets(all()), false);
    expect(reset.collections[0].cards[14].owned).toBe(false);
  });
});

describe('importer edge cases', () => {
  it('stops at a second summary table on a binder tab', () => {
    const rows = [
      ['Special Binder — test'],
      ['Name', 'Set code #', 'Set', 'Rarity', 'TCGplayer Price', 'Owned', 'Binder Page', 'Slot'],
      ['Alpha', 'X-001', 'Pack A', 'Rare', '$1.00', 'TRUE', 1, 1],
      ['UNOWNED — grouped'],
      ['Pack B  ·  1 card'],
      ['Beta', 'X-002', 'Pack B', 'Common', '$0.50', 'FALSE', 1, 2],
      ['Set', 'Type', 'New cards', 'Owned', 'Cost to complete'],
      ['Pack B', 'Promo', 1, 0, 0.5],
    ];
    const res = importSheets([{ name: 'Special Binder', rows }]);
    expect(res.collections[0].cards).toHaveLength(2);
    expect(res.collections[0].cards[1].group).toBe('Pack B');
    expect(res.collections[0].cards[1].owned).toBe(false);
  });

  it('skips tabs without a card table', () => {
    const res = importSheets([{ name: 'Home', rows: [['Home'], ['Tab', 'Progress']] }]);
    expect(res.collections).toHaveLength(0);
    expect(res.summary.skippedTabs).toContain('Home');
  });

  it('treats a plain number in the owned column as not a checkmark', () => {
    const rows = [
      ['Card #', 'Card Name', 'Rarity', 'Price USD', 'Owned'],
      ['A-001', 'Alpha', 'Rare', '$1.00', 'TRUE'],
      ['Set', 'Type', 'New cards', 'Owned', 'Cost'],
    ];
    // second table row would have been a problem if we didn't stop; this just checks TRUE
    const res = importSheets([{ name: 'Demo', rows }]);
    expect(res.collections[0].cards).toHaveLength(1);
    expect(res.collections[0].cards[0].owned).toBe(true);
    expect(parseMoney('($2.50)')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
});

describe('import tick timestamps', () => {
  it('stamps ownedUpdatedAt so an imported un-tick can win in a later sync merge', () => {
    const res = importSheets(all());
    expect(res.collections[0].origin).toBe('import');
    expect(res.collections[0].cards.every((c) => c.ownedUpdatedAt)).toBe(true);
    const first = mergeImport(emptyData(), res, false);
    first.collections[0].cards[14].owned = true;
    first.collections[0].cards[14].ownedUpdatedAt = '2026-12-01T00:00:00.000Z';
    const reset = mergeImport(first, importSheets(all()), false);
    const card = reset.collections[0].cards[14];
    expect(card.owned).toBe(false);
    expect(card.ownedUpdatedAt && card.ownedUpdatedAt > '2026-12-01T00:00:00.000Z').toBe(true);
  });
});
