import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { matchScannedName } from '../src/lib/scan-name';
import { suggestCardNames } from '../src/lib/scan-suggest';
import { parseScannedSetCode } from '../src/lib/scan-v13';
import { cardPagePath } from '../src/lib/card-page-path';
import { safeDecode } from '../src/App';
import { scanOpenTarget } from '../src/components/ScanButton';
import type { AppData } from '../src/lib/types';

const namesJson = JSON.parse(readFileSync('public/card-names.json', 'utf8'));
const names: string[] = Array.isArray(namesJson) ? namesJson : namesJson.names;
const seed = () => JSON.parse(readFileSync('/workspace/cardvault-wishlist/collection.json', 'utf8')) as AppData;

describe('vc58 scanner: @ names and noisy reads', () => {
  it('matches "Linkslayer @Ignister" exactly', () => {
    expect(matchScannedName('Linkslayer @Ignister', names)).toEqual({ kind: 'one', name: 'Linkslayer @Ignister' });
  });
  it('offers "Linkslayer @Ignister" as the top suggestion for the OCR typo "Linkslater @ ignister"', () => {
    const hit = matchScannedName('Linkslater @ ignister', names);
    if (hit.kind === 'one') expect(hit.name).toBe('Linkslayer @Ignister');
    else {
      const sugg = suggestCardNames('Linkslater @ ignister', names);
      expect(sugg.length).toBeGreaterThan(0);
      expect(sugg[0].name).toBe('Linkslayer @Ignister');
    }
  });
  it('suggests close names for other noisy reads', () => {
    expect(suggestCardNames('Linkslayer Ignister', names)[0].name).toBe('Linkslayer @Ignister');
    expect(suggestCardNames('Dark Magican', names).map((s) => s.name)).toContain('Dark Magician');
  });
});

describe('vc58 scanner: set code resolves even with a garbled or missing name', () => {
  it('finds the code when the name line is garbled', () => {
    const parsed = parseScannedSetCode('Linkslater @ ignister\nDUAD-EN007\nATK/2000');
    expect(parsed?.code).toBe('DUAD-EN007');
  });
  it('a code alone parses', () => {
    expect(parseScannedSetCode('DUAD-EN008')?.code).toBe('DUAD-EN008');
    expect(parseScannedSetCode('DUAD-EN0O7')?.code).toBe('DUAD-EN007');
  });
  it('opens Linkslayer @Ignister from its code on an encoded card route', () => {
    const cols = seed().collections;
    const target = scanOpenTarget(cols, 'DUAD-EN007', 'Linkslayer @Ignister');
    expect(target).toBeTruthy();
    if (target!.startsWith('/card/')) expect(safeDecode(target!.split('?')[0].slice('/card/'.length))).toBe('Linkslayer @Ignister');
  });
});

describe('vc58 card route round-trip with special characters', () => {
  for (const name of ['Linkslayer @Ignister', 'D/D/D Oblivion King Abyss Ragnarok', "Magician's Souls", 'Aussa the Earth Channeler & friends', 'C#?', '100% Dragon', '50% off "Sale"']) {
    it(name, () => {
      const path = cardPagePath(name, 'DUAD-EN007', 'Common');
      const [p, qs] = path.split('?');
      const arg = p.split('/').slice(2).join('/');
      expect(safeDecode(arg)).toBe(name);
      expect(new URLSearchParams(qs).get('code')).toBe('DUAD-EN007');
      expect(path).not.toMatch(/[^%]@|#/);
    });
  }
  it('a stray % never throws', () => {
    expect(safeDecode('100%')).toBe('100%');
  });
});

describe('vc58 Vault Home scanner host keeps its result bar visible', () => {
  it('does not put the [hidden] attribute on the home scanner host', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).not.toMatch(/global-search-scan-host" hidden/);
    const css = readFileSync('src/styles.css', 'utf8');
    expect(css).toMatch(/\.global-search-scan-host > button\.top-scan \{ display: none/);
  });
});
