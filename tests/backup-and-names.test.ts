import { describe, expect, it } from 'vitest';
import { parseBackup } from '../src/lib/backup';
import { queryNamesFor } from '../src/lib/ygo';

const valid = {
  version: 1 as const,
  updatedAt: '2026-12-06T00:00:00.000Z',
  trunks: [],
  collections: [{
    id: 'demo', name: 'Demo Set', kind: 'set' as const, source: 'Demo Set',
    cards: [{ id: 'demo:0', number: 'DEMA-EN001', name: 'Sample Dragon Alpha', rarity: 'Common', price: 0.1, owned: true }],
  }],
};

describe('parseBackup', () => {
  it('accepts a well-formed backup', () => {
    const d = parseBackup(JSON.parse(JSON.stringify(valid)));
    expect(d.collections).toHaveLength(1);
    expect(d.collections[0].cards[0].name).toBe('Sample Dragon Alpha');
  });
  it('rejects a missing collections list', () => {
    expect(() => parseBackup({ version: 1 })).toThrow(/missing collections/i);
  });
  it('rejects an empty collection object that would white-screen the app', () => {
    expect(() => parseBackup({ version: 1, collections: [{}] })).toThrow(/missing/i);
  });
  it('rejects a card that is missing required fields', () => {
    expect(() => parseBackup({ version: 1, collections: [{ id: 'x', name: 'X', kind: 'set', cards: [{ id: '1' }] }] })).toThrow(/missing a name/i);
  });
  it('rejects a wrong version and non-JSON shapes', () => {
    expect(() => parseBackup({ version: 2, collections: [] })).toThrow(/different version/i);
    expect(() => parseBackup('nope')).toThrow(/not a CardVault backup/i);
    expect(() => parseBackup(null)).toThrow(/not a CardVault backup/i);
  });
});

describe('queryNamesFor', () => {
  it('strips trailing variant suffixes', () => {
    expect(queryNamesFor('Blue-Eyes Toon Dragon (extended art)').exact).toEqual([
      'Blue-Eyes Toon Dragon (extended art)',
      'Blue-Eyes Toon Dragon',
    ]);
    expect(queryNamesFor('Gagaga Girl (Alternate Art)').exact).toContain('Gagaga Girl');
    expect(queryNamesFor('Example (Promo) (extended art)').exact).toEqual([
      'Example (Promo) (extended art)',
      'Example (Promo)',
      'Example',
    ]);
  });
  it('leaves ordinary names alone', () => {
    expect(queryNamesFor('Cyberse Wizard').exact).toEqual(['Cyberse Wizard']);
  });
});
