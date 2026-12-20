import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { compareSetNumber } from '../src/lib/sort-prefs';
import { mergeAllPrintings } from '../src/lib/all-printings';
import { familyOwnedId, findPrintingHomes, markOwnedActions } from '../src/lib/printing-homes';
import { guardCollectionRows } from '../src/lib/catalog';
import type { AppData, Collection } from '../src/lib/types';

const seed = () => JSON.parse(readFileSync('/workspace/cardvault-wishlist/collection.json', 'utf8')) as AppData;

describe('vc58 classic set trunk sorts by numeric card number', () => {
  it('PSV-000 < PSV-EN001 < PSV-EN002 < PSV-003 < PSV-EN004', () => {
    const codes = ['PSV-EN004', 'PSV-003', 'PSV-EN002', 'PSV-000', 'PSV-EN001', 'PSV-103', 'PSV-EN016'];
    expect([...codes].sort(compareSetNumber)).toEqual(['PSV-000', 'PSV-EN001', 'PSV-EN002', 'PSV-003', 'PSV-EN004', 'PSV-EN016', 'PSV-103']);
  });
  it('works for LOB / MRD / SRL / MRL / IOC and keeps other sets ordered', () => {
    expect(['LOB-EN002', 'LOB-001', 'LOB-EN000'].sort(compareSetNumber)).toEqual(['LOB-EN000', 'LOB-001', 'LOB-EN002']);
    expect(['SRL-EN010', 'MRL-002', 'SRL-001'].sort(compareSetNumber)).toEqual(['SRL-001', 'MRL-002', 'SRL-EN010']);
    expect(['IOC-EN111', 'IOC-E005', 'IOC-010'].sort(compareSetNumber)).toEqual(['IOC-E005', 'IOC-010', 'IOC-EN111']);
    expect(['BLMM-EN010', 'BLMM-EN002'].sort(compareSetNumber)).toEqual(['BLMM-EN002', 'BLMM-EN010']);
  });
});

describe('vc58 Goblin Attack Force: Original vs 25th Anniversary', () => {
  const api = [
    { setName: "Pharaoh's Servant", setCode: 'PSV-094', rarity: 'Ultra Rare', price: 6.89 },
    { setName: "Pharaoh's Servant", setCode: 'PSV-E094', rarity: 'Ultra Rare', price: 19.13 },
    { setName: "Pharaoh's Servant (25th Anniversary Edition)", setCode: 'PSV-EN094', rarity: 'Ultra Rare', price: 7.46 },
  ];
  const psv = (ownedPrinting: string): Collection => ({
    id: 'pharaohs-servant', name: "Pharaoh's Servant", kind: 'set', source: 't', setCode: 'PSV',
    cards: [{ id: 'g', number: 'PSV-094', name: 'Goblin Attack Force', rarity: 'Ultra Rare', price: 6.89, owned: true, ownedPrinting,
      printings: [
        { id: 'psv', label: 'Original', number: 'PSV-094', rarity: 'Ultra Rare', price: 6.89 },
        { id: 'psv-25th', label: '25th Anniversary', number: 'PSV-EN094', rarity: 'Ultra Rare', price: 7.46 },
      ] }],
  });
  it('lists PSV-094, PSV-E094 and PSV-EN094 as separate printings with their own prices', () => {
    const rows = mergeAllPrintings('Goblin Attack Force', api, [psv('psv-25th')]);
    const by = Object.fromEntries(rows.map((r) => [r.setCode, r]));
    expect(by['PSV-094']?.price).toBe(6.89);
    expect(by['PSV-E094']?.price).toBe(19.13);
    expect(by['PSV-EN094']?.price).toBe(7.46);
  });
  it('owned as 25th stars only PSV-EN094; owned as Original stars only PSV-094; the one slot stays owned', () => {
    const a = mergeAllPrintings('Goblin Attack Force', api, [psv('psv-25th')]);
    expect(a.find((r) => r.setCode === 'PSV-EN094')?.owned).toBe(true);
    expect(a.find((r) => r.setCode === 'PSV-094')?.owned).toBe(false);
    const b = mergeAllPrintings('Goblin Attack Force', api, [psv('psv')]);
    expect(b.find((r) => r.setCode === 'PSV-094')?.owned).toBe(true);
    expect(b.find((r) => r.setCode === 'PSV-EN094')?.owned).toBe(false);
    expect(psv('psv').cards[0].owned && psv('psv-25th').cards[0].owned).toBe(true);
  });
  it('selecting either printing finds the same PSV row and marks it as that printing', () => {
    const cols = [psv('psv-25th')];
    const orig = { setCode: 'PSV-094', setName: "Pharaoh's Servant", rarity: 'Ultra Rare', price: 6.89 };
    const ann = { setCode: 'PSV-EN094', setName: "Pharaoh's Servant (25th Anniversary Edition)", rarity: 'Ultra Rare', price: 7.46 };
    expect(findPrintingHomes(cols, 'Goblin Attack Force', orig)[0]?.col.id).toBe('pharaohs-servant');
    expect(findPrintingHomes(cols, 'Goblin Attack Force', orig)[0]?.owned).toBe(false);
    expect(findPrintingHomes(cols, 'Goblin Attack Force', ann)[0]?.owned).toBe(true);
    expect(markOwnedActions(cols, 'Goblin Attack Force', orig)).toEqual([expect.objectContaining({ type: 'setOwnedPrinting', collectionId: 'pharaohs-servant', printingId: 'psv' })]);
    expect(familyOwnedId(cols[0], cols[0].cards[0])).toBe('psv-25th');
  });
  it('the real seed has no PSV-xxx / PSV-ENxxx duplicate slots', () => {
    const psvCol = guardCollectionRows(seed()).collections.find((c) => c.id === 'pharaohs-servant')!;
    const suf = psvCol.cards.map((k) => Number((k.number.match(/(\d+)$/) ?? [])[1]));
    expect(new Set(suf).size).toBe(suf.length);
  });
});
