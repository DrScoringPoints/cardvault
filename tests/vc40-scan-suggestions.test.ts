import { describe, expect, it } from 'vitest';
import fs from 'fs';
import { looseCodeFromText, suggestCardNames, suggestSetCodes } from '../src/lib/scan-suggest';
import { matchScannedName } from '../src/lib/scan-name';
import { parseScannedSetCode } from '../src/lib/scan-v13';

const snap = JSON.parse(fs.readFileSync('public/tcgcsv-prices.json', 'utf8'));
const known = new Set<string>();
for (const g of Object.values(snap.groups) as any[]) for (const [, r] of g.printings) known.add(String(r.number).toUpperCase());
const names: string[] = JSON.parse(fs.readFileSync('public/card-names.json', 'utf8')).names;
const codes = (q: string) => suggestSetCodes(q, known).map((s) => s.code);
const closeNames = (q: string) => suggestCardNames(q, names).map((s) => s.name);

describe('vc40 closest set-code suggestions', () => {
  it('O read instead of 0', () => {
    expect(codes('LOB-ENO01')[0]).toBe('LOB-EN001');
    expect(codes('PSV-OO8')[0]).toBe('PSV-008');
  });
  it('0 read instead of O in the prefix', () => {
    expect(codes('L0B-EN001')[0]).toBe('LOB-EN001');
  });
  it('missing dash', () => {
    expect(codes('MRDENO35')[0]).toBe('MRD-EN035');
  });
  it('one wrong character', () => {
    expect(codes('SDK-0O1')[0]).toBe('SDK-001');
    expect(codes('SDY-OO6')[0]).toBe('SDY-006');
  });
  it('loose code pulled from an unparsed read', () => {
    expect(looseCodeFromText('L0B ENOO1')).toBe('L0B-ENOO1');
    expect(codes(looseCodeFromText('L0B ENOO1')!)[0]).toBe('LOB-EN001');
    expect(looseCodeFromText('Blue Eyes White Dragon')).toBeNull();
  });
  it('returns at most 5, closest first', () => {
    const s = suggestSetCodes('LOB-ENO01', known);
    expect(s.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < s.length; i++) expect(s[i - 1].score).toBeGreaterThanOrEqual(s[i].score);
  });
  it('nothing close gives no options', () => {
    expect(codes('XYZ-999')).toEqual([]);
    expect(codes('QQ-1')).toEqual([]);
  });
});

describe('vc40 closest card-name suggestions', () => {
  it('misread letters', () => {
    expect(closeNames('Dark Maglcian')[0]).toBe('Dark Magician');
    expect(closeNames('BIue-Eyes White Drag0n')[0]).toBe('Blue-Eyes White Dragon');
    expect(closeNames('Kuribohh')[0]).toBe('Kuriboh');
  });
  it('partial read', () => {
    expect(closeNames('Stardust Drag')).toContain('Stardust Dragon');
  });
  it('returns at most 5', () => {
    expect(closeNames('Dark Maglcian').length).toBeLessThanOrEqual(5);
  });
  it('nothing close gives no options', () => {
    expect(closeNames('qqzzxx vvww')).toEqual([]);
  });
  it('exact matches still resolve as before', () => {
    expect(matchScannedName('Dark Magician', names)).toEqual({ kind: 'one', name: 'Dark Magician' });
    expect(matchScannedName('Monster Reborn', names)).toEqual({ kind: 'one', name: 'Monster Reborn' });
    expect(parseScannedSetCode('LOB-EN001')).toMatchObject({ code: 'LOB-EN001', exact: true });
  });
});

describe('vc40 set-code aliases', () => {
  it('lists LOB-EN001 and LOB-001 as one option, preferring the collection form', async () => {
    const { codeAliases, dedupeCodeAliases } = await import('../src/lib/scan-suggest');
    expect(codeAliases('LOB-EN001')).toEqual(['LOB-EN001', 'LOB-001']);
    expect(codeAliases('LOB-001')).toEqual(['LOB-001', 'LOB-EN001']);
    const list = suggestSetCodes('LOB-ENO01', known, undefined, 15);
    const deduped = dedupeCodeAliases(list, known, (c) => !/-EN[0-9]/.test(c) && known.has(c));
    expect(deduped[0].code).toBe('LOB-001');
    expect(deduped.map((d) => d.code)).not.toContain('LOB-EN001');
  });
});
