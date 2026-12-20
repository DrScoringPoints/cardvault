import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AZ_DEFAULT_STATUS, applyFilters, azEffectiveStatus, itemsOf, type FilterState } from '../src/lib/filter';
import type { AppData } from '../src/lib/types';

const seed = JSON.parse(readFileSync('/workspace/cardvault-wishlist/collection.json', 'utf8')) as AppData;
const az = seed.collections.find((c) => c.id === 'special-binder-a-z')!;
const items = itemsOf([az]);
const base: FilterState = { q: '', status: AZ_DEFAULT_STATUS, rarity: '', sort: 'name', groupBy: 'none' };

describe('vc57 A to Z binder', () => {
  it('defaults to Owned cards', () => {
    expect(AZ_DEFAULT_STATUS).toBe('owned');
    const shown = applyFilters(items, base);
    expect(shown.length).toBe(items.filter((it) => it.card.owned).length);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((it) => it.card.owned)).toBe(true);
    const src = readFileSync('src/components/CollectionView.tsx', 'utf8');
    expect(src).toContain("id === SPECIAL_BINDER_ID ? { status: AZ_DEFAULT_STATUS } : {}");
  });

  it('searching shows owned AND needed matches even while Owned is selected', () => {
    const owned = items.find((it) => it.card.owned)!;
    const needed = items.find((it) => !it.card.owned)!;
    for (const target of [owned, needed]) {
      const q = target.card.name;
      const shown = applyFilters(items, { ...base, q, status: azEffectiveStatus(base.status, q) });
      const hit = shown.find((it) => it.card.id === target.card.id);
      expect(hit, q).toBeTruthy();
      expect(hit!.card.owned).toBe(target.card.owned);
    }
    expect(azEffectiveStatus('owned', 'dark')).toBe('all');
    expect(azEffectiveStatus('owned', '  ')).toBe('owned');
    expect(azEffectiveStatus('needed', '')).toBe('needed');
  });

  it('drops the old menu clutter only on the A to Z binder', () => {
    const src = readFileSync('src/components/CollectionView.tsx', 'utf8');
    for (const marker of [
      '{usesNamePrintings(col) && !isAzBinder && (',
      '{!isAzBinder && <section className="rarity-bars">',
      '{col.description && !isAzBinder && (',
      '{!isAzBinder && <div className="seg" role="group" aria-label="View"',
      '{!isAzBinder && (<>',
      'aria-label="Search the A to Z binder"',
      'showStatus={azSearching}',
    ]) expect(src, marker).toContain(marker);
  });
});
