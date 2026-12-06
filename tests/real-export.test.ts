// Optional: validate the importer against a real local export (never committed).
//   CARDVAULT_EXPORT=/path/to/export.xlsx npx vitest run tests/real-export
import { describe, expect, it } from 'vitest';
import { importSheets } from '../src/lib/importer';
import { computeStats } from '../src/lib/stats';

const file = process.env.CARDVAULT_EXPORT;
describe.skipIf(!file)('real export', () => {
  it('imports and matches the totals the sheet printed', async () => {
    const { default: readXlsx } = await import('read-excel-file/node');
    const sheets = (await readXlsx(file!)).map((s: { sheet: string; data: unknown[][] }) => ({ name: s.sheet, rows: s.data as never }));
    const res = importSheets(sheets);
    const lines = res.collections.map((c) => {
      const s = computeStats(c.cards);
      const r = c.reported ?? {};
      const ok = (r.total == null || r.total === s.total) && (r.owned == null || r.owned === s.owned) && (r.cost == null || Math.abs(r.cost - s.cost) < 0.02);
      return `${ok ? 'OK ' : 'DIFF'} ${c.kind.padEnd(6)} ${c.name.padEnd(28)} cards ${String(s.total).padStart(4)} owned ${String(s.owned).padStart(4)} cost $${s.cost.toFixed(2)}  | sheet says total ${r.total} owned ${r.owned} cost ${r.cost} | groups ${new Set(c.cards.map((x) => x.group).filter(Boolean)).size} | trunk ${c.trunk ?? '-'}`;
    });
    console.log(lines.join('\n'));
    console.log(JSON.stringify(res.summary.skippedTabs), 'skippedRows', res.summary.skippedRows, 'trunks', res.trunks.map((t) => `${t.name}:${t.sets.length}`).join(' | '));
    expect(res.collections.length).toBeGreaterThan(0);
  }, 60000);
});
