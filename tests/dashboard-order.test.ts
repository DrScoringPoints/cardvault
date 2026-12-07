import { describe, expect, it } from 'vitest';
import { collectionMatchesFilter, neighborCollections, orderedCollections } from '../src/lib/dashboard-order';
import type { Collection, Trunk } from '../src/lib/types';

const c = (p: Partial<Collection> & Pick<Collection, 'id' | 'name'>): Collection => ({
  kind: 'set', source: 'test', cards: [], ...p,
});

describe('dashboard collection order', () => {
  const trunks: Trunk[] = [
    { name: 'Trunk Vol. 1', description: 'first trunk', sets: [] },
    { name: 'Trunk Vol. 2', description: '', sets: [] },
  ];
  const collections: Collection[] = [
    c({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', kind: 'set', series: 'main', tcgDate: '2002-03-08', trunk: 'Trunk Vol. 1' }),
    c({ id: 'mrd', name: 'Metal Raiders', setCode: 'MRD', kind: 'set', series: 'main', tcgDate: '2002-06-26', trunk: 'Trunk Vol. 1' }),
    c({ id: 'custom', name: 'My Picks', kind: 'custom', origin: 'custom' }),
    c({ id: 'az', name: 'Special Binder (A-Z)', kind: 'binder' }),
    c({ id: 'srl', name: 'Spell Ruler', setCode: 'SRL', kind: 'set', series: 'main', tcgDate: '2002-09-16' }),
    c({ id: 'psv', name: "Pharaoh's Servant", setCode: 'PSV', kind: 'set', series: 'main', tcgDate: '2002-10-20' }),
    c({ id: 'mfc', name: 'Magician\'s Force', setCode: 'MFC', kind: 'set', series: 'side', tcgDate: '2003-10-10' }),
    c({ id: 'loose', name: 'Promo Odds', kind: 'set' }),
  ];

  it('follows the dashboard: trunks, then custom, binders, main by date, side, then loose sets', () => {
    expect(orderedCollections(collections, trunks).map((x) => x.id)).toEqual([
      'lob', 'mrd', 'custom', 'az', 'psv', 'srl', 'mfc', 'loose',
    ]);
  });

  it('respects the dashboard name/code filter and disables neighbors at the ends', () => {
    expect(collectionMatchesFilter(collections[5], 'psv')).toBe(true);
    const filtered = orderedCollections(collections, trunks, 'raider');
    expect(filtered.map((x) => x.id)).toEqual(['mrd']);
    const mid = neighborCollections(collections, trunks, 'psv');
    expect(mid.prev?.id).toBe('az');
    expect(mid.next?.id).toBe('srl');
    const first = neighborCollections(collections, trunks, 'lob');
    expect(first.prev).toBeUndefined();
    expect(first.next?.name).toBe('Metal Raiders');
    const last = neighborCollections(collections, trunks, 'loose');
    expect(last.next).toBeUndefined();
    expect(last.prev?.id).toBe('mfc');
    const only = neighborCollections(collections, trunks, 'mrd', 'raider');
    expect(only.prev).toBeUndefined();
    expect(only.next).toBeUndefined();
    expect(only.total).toBe(1);
  });

  it('falls back to the unfiltered dashboard order when the open collection is hidden by the filter', () => {
    const n = neighborCollections(collections, trunks, 'psv', 'raider');
    expect(n.prev?.id).toBe('az');
    expect(n.next?.id).toBe('srl');
  });
});
