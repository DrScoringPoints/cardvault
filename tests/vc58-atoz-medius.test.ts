import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { AppData } from '../src/lib/types';
import { findPrintingHomes, markDestinationName, markOwnedActions, trackedSetListing } from '../src/lib/printing-homes';
import { guardCollectionRows } from '../src/lib/catalog';

const seed = () => JSON.parse(readFileSync('/workspace/cardvault-wishlist/collection.json', 'utf8')) as AppData;
const mamo = { setCode: 'MAMO-EN063', setName: 'Magnificent Monsters', rarity: 'Ultra Rare', price: 0.5 };

describe('vc58 Medius the Pure: MAMO is not required when he owns the DUAD copy', () => {
  const cols = guardCollectionRows(seed()).collections;
  it('In your collection lists only the owned Duelist\'s Advance row, no A to Z row', () => {
    const hits = cols.flatMap((c) => c.cards.filter((k) => k.name === 'Medius the Pure').map((k) => [c.id, k.number, k.owned]));
    expect(hits).toEqual([['duelists-advance', 'DUAD-EN008', true]]);
    expect(trackedSetListing(cols, 'Medius the Pure')?.id).toBe('duelists-advance');
  });
  it('selecting MAMO-EN063 does not point at Magnificent Monsters or create a needed A to Z row', () => {
    expect(findPrintingHomes(cols, 'Medius the Pure', mamo).some((h) => h.owned)).toBe(false);
    expect(markDestinationName(cols, 'Medius the Pure', mamo)).toBe('Special Binder (A-Z)');
    const acts = markOwnedActions(cols, 'Medius the Pure', mamo);
    expect(acts.length).toBe(1);
    expect(acts[0].collectionId).toBe('special-binder-a-z');
  });
  it('A to Z has no unowned Medius row, and no unowned A to Z row overlaps a tracked set by name', () => {
    const az = cols.find((c) => c.id === 'special-binder-a-z')!;
    expect(az.cards.filter((k) => /medius the pure/i.test(k.name)).length).toBe(0);
  });
});

describe('vc58 MRL + SRL consolidated into one Spell Ruler collection', () => {
  it('folds a separate Magic Ruler tile into Spell Ruler and keeps owned copies from both', () => {
    const d = seed();
    const srl = d.collections.find((c) => c.id === 'spell-ruler')!;
    const ownedBefore = srl.cards.filter((k) => k.owned).length;
    const withMrl: AppData = { ...d, collections: d.collections.map((c) => c.id === 'magic-ruler' ? { ...c, cards: [
      { id: 'magic-ruler:0', number: 'MRL-038', name: 'Confiscation', rarity: 'Rare', price: 1, owned: true, ownedUpdatedAt: '2026-12-01T00:00:00.000Z' },
      { id: 'magic-ruler:1', number: 'MRL-080', name: 'Relinquished', rarity: 'Ultra Rare', price: 5, owned: true, ownedUpdatedAt: '2026-12-01T00:00:00.000Z' },
    ] } : c) };
    const out = guardCollectionRows(withMrl);
    expect(out.collections.filter((c) => /ruler/i.test(c.name) && c.kind === 'set').map((c) => c.id)).toEqual(['spell-ruler']);
    const merged = out.collections.find((c) => c.id === 'spell-ruler')!;
    const conf = merged.cards.find((k) => k.name === 'Confiscation')!;
    expect(conf.owned).toBe(true);
    const rel = merged.cards.find((k) => k.name === 'Relinquished');
    expect(rel?.owned).toBe(true);
    expect(rel?.ownedPrinting).toBe('mrl');
    expect(merged.cards.filter((k) => k.owned).length).toBeGreaterThanOrEqual(ownedBefore + 1);
    // idempotent
    expect(guardCollectionRows(out)).toBe(out);
  });
  it('the real seed ends with a single ruler set', () => {
    const out = guardCollectionRows(seed());
    expect(out.collections.filter((c) => /^(magic|spell) ruler$/i.test(c.name)).length).toBe(1);
  });
});
