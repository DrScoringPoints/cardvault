import { describe, expect, it } from 'vitest';
import type { Collection } from '../src/lib/types';
import { buildEraDrawers, classifySetEra, isStartedSet } from '../src/lib/vault-eras';
import { BUSTER_BLADER_HERO_URL, getChibiIconForSet, pickSignatureCard, VAULT_CHIBI_ICONS } from '../src/lib/vault-icons';

function mkSet(id: string, name: string, setCode: string, tcgDate: string, ownedCount = 0): Collection {
  return {
    id,
    name,
    kind: 'set',
    source: 'test',
    setCode,
    tcgDate,
    cards: [
      { id: `${id}:1`, number: `${setCode}-001`, name: 'Common Card', rarity: 'Common', price: 0.25, owned: ownedCount > 0 },
      { id: `${id}:2`, number: `${setCode}-002`, name: 'Boss Monster', rarity: 'Secret Rare', price: 45, owned: ownedCount > 1 },
    ],
  };
}

describe('1.0.6.0 Buster Blader Bank Vault eras & PS2 chibi icons', () => {
  it('classifies Yu-Gi-Oh! sets across all eras without losing any set', () => {
    const sets: Collection[] = [
      mkSet('psv', "Pharaoh's Servant", 'PSV', '2002-10-20', 2),
      mkSet('crv', 'Cybernetic Revolution', 'CRV', '2005-08-17', 0),
      mkSet('tdgs', 'The Duelist Genesis', 'TDGS', '2008-09-02', 0),
      mkSet('genf', 'Generation Force', 'GENF', '2011-08-16', 0),
      mkSet('duea', 'Duelist Alliance', 'DUEA', '2014-08-15', 0),
      mkSet('cotd', 'Code of the Duelist', 'COTD', '2017-08-03', 1),
      mkSet('info', 'The Infinite Forbidden', 'INFO', '2024-07-18', 1),
      mkSet('promo', 'Mystery Promo', 'PRM', '', 0),
    ];

    expect(classifySetEra(sets[0])).toBe('dm');
    expect(classifySetEra(sets[1])).toBe('gx');
    expect(classifySetEra(sets[2])).toBe('5ds');
    expect(classifySetEra(sets[3])).toBe('zexal');
    expect(classifySetEra(sets[4])).toBe('arcv');
    expect(classifySetEra(sets[5])).toBe('vrains');
    expect(classifySetEra(sets[6])).toBe('modern');
    expect(classifySetEra(sets[7])).toBe('other');

    const drawers = buildEraDrawers(sets);
    const started = drawers.find((d) => d.era.id === 'started')!;
    expect(started.collections.map((c) => c.id).sort()).toEqual(['cotd', 'info', 'psv']);
    expect(isStartedSet(sets[0])).toBe(true);
    expect(isStartedSet(sets[1])).toBe(false);

    const eraTotal = drawers.filter((d) => d.era.id !== 'started').reduce((s, d) => s + d.collections.length, 0);
    expect(eraTotal).toBe(sets.length);
  });

  it('ships hero vault art and all registered platform-free chibi WebP icons as instant data URLs', () => {
    expect(BUSTER_BLADER_HERO_URL.startsWith('data:image/webp;base64,')).toBe(true);

    for (const [code, entry] of Object.entries(VAULT_CHIBI_ICONS)) {
      expect(entry.url.startsWith('data:image/webp;base64,')).toBe(true);
      const resolved = getChibiIconForSet(code);
      expect(resolved?.monster).toBe(entry.monster);
    }
    expect(getChibiIconForSet('psv-en000')?.monster).toBe('Jinzo');
    expect(getChibiIconForSet('UNKNOWN')).toBeNull();
  });

  it('picks the highest-value signature card for non-chibi set tiles', () => {
    const s = mkSet('duad', "Duelist's Advance", 'DUAD', '2025-07-03', 0);
    expect(pickSignatureCard(s)?.name).toBe('Boss Monster');
  });
});
