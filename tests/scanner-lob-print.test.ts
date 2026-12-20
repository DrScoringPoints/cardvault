import { describe, expect, it } from 'vitest';
import { findTrunkMatch, scanOpenTarget } from '../src/components/ScanButton';
import type { Collection } from '../src/lib/types';

const card = (number: string, name: string) => ({ id: number + name, number, name, rarity: 'Ultra Rare', owned: false }) as any;
const cols: Collection[] = [
  { id: 'battles-of-legend-monster-mayhem', name: 'Battles of Legend: Monster Mayhem', kind: 'set', setCode: 'BLMM', source: 't', cards: [card('BLMM-EN001', 'Blue-Eyes White Dragon')] } as any,
  { id: 'legend-of-blue-eyes-white-dragon', name: 'Legend of Blue Eyes White Dragon', kind: 'set', setCode: 'LOB', source: 't', cards: [card('LOB-001', 'Blue-Eyes White Dragon'), card('LOB-027', 'Aqua Madoor')] } as any,
];
const noLob = [cols[0]];

describe('scanner opens the exact set print', () => {
  it('LOB-001 opens the LOB print, not the BLMM-EN001 reprint', () => {
    const t = scanOpenTarget(cols, 'LOB-001', 'Blue-Eyes White Dragon');
    expect(t).toBe('/c/legend-of-blue-eyes-white-dragon?focus=lob-001%7Cblue-eyes%20white%20dragon');
    expect(t).not.toContain('blmm');
  });
  it('LOB-EN001 (same print, other writing) opens the LOB row', () => {
    expect(scanOpenTarget(cols, 'LOB-EN001', 'Blue-Eyes White Dragon')).toContain('legend-of-blue-eyes-white-dragon');
  });
  it('LOB-001 with no LOB row in his collections opens the card page on LOB-001, not BLMM', () => {
    const t = scanOpenTarget(noLob, 'LOB-001', 'Blue-Eyes White Dragon');
    expect(t).toBe('/card/Blue-Eyes%20White%20Dragon?scan=LOB-001');
  });
  it('BLMM-EN001 still opens its own BLMM row', () => {
    expect(scanOpenTarget(cols, 'BLMM-EN001', 'Blue-Eyes White Dragon')).toContain('battles-of-legend-monster-mayhem');
  });
  it('a name scan (no set code) still falls back to the card by name', () => {
    expect(findTrunkMatch(cols, 'Blue-Eyes White Dragon', 'Blue-Eyes White Dragon')?.colId).toBe('battles-of-legend-monster-mayhem');
    expect(scanOpenTarget(cols, 'Blue-Eyes White Dragon', 'Blue-Eyes White Dragon')).toContain('/c/');
  });
});
