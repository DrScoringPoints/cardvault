import { describe, expect, it } from 'vitest';
import { collectionEra, collectionGroupId, filterBrowse, mergeBrowse, pinThenSort, progressBucket, pushRecent, sortCollections, togglePinList } from '../src/lib/dashboard-order';
import { parseBackup } from '../src/lib/backup';
import { mergeAppData } from '../src/lib/sync';
import { reducer } from '../src/lib/useStore';
import type { AppData, Card, Collection } from '../src/lib/types';

const card = (p: Partial<Card> = {}): Card => ({ id: 'c', number: 'LOB-001', name: 'Blue-Eyes', rarity: 'Ultra Rare', price: 10, owned: false, ...p });
const col = (p: Partial<Collection> & Pick<Collection, 'id' | 'name'>): Collection => ({ source: 'x', kind: 'set', cards: [], ...p });

describe('collection groups and eras', () => {
  it('uses catalog series, then name heuristics, then Other; binders are My Binders', () => {
    expect(collectionGroupId(col({ id: 'a', name: 'Legend of Blue Eyes', series: 'main' }))).toBe('core');
    expect(collectionGroupId(col({ id: 'b', name: 'Battles of Legend', series: 'side' }))).toBe('side');
    expect(collectionGroupId(col({ id: 'c', name: 'Structure Deck: Fire Kings' }))).toBe('structure');
    expect(collectionGroupId(col({ id: 'd', name: '2024 Mega-Tin' }))).toBe('tin');
    expect(collectionGroupId(col({ id: 'e', name: 'Lost Art Promotion' }))).toBe('promo');
    expect(collectionGroupId(col({ id: 'f', name: 'Personal Binder', kind: 'binder' }))).toBe('binder');
    expect(collectionGroupId(col({ id: 'g', name: 'Mystery Set' }))).toBe('other');
  });

  it('maps release dates to DM / GX / 5D\'s / ZEXAL / ARC-V / VRAINS / modern', () => {
    expect(collectionEra(col({ id: 'a', name: 'LOB', tcgDate: '2002-03-08' }))).toBe('dm');
    expect(collectionEra(col({ id: 'b', name: 'TLM', tcgDate: '2005-08-17' }))).toBe('gx');
    expect(collectionEra(col({ id: 'c', name: 'TDGS', tcgDate: '2008-08-12' }))).toBe('5ds');
    expect(collectionEra(col({ id: 'd', name: 'GENF', tcgDate: '2011-08-16' }))).toBe('zexal');
    expect(collectionEra(col({ id: 'e', name: 'DUEA', tcgDate: '2014-08-15' }))).toBe('arcv');
    expect(collectionEra(col({ id: 'f', name: 'COTD', tcgDate: '2017-08-04' }))).toBe('vrains');
    expect(collectionEra(col({ id: 'g', name: 'ROTD', tcgDate: '2020-08-07' }))).toBe('modern');
    expect(collectionEra(col({ id: 'h', name: 'Unknown' }))).toBeNull();
  });
});

describe('browse sort, pins, recents, progress', () => {
  const a = col({ id: 'a', name: 'Alpha', tcgDate: '2020-01-01', cards: [card({ owned: true }), card({ id: '2' })] }); // 50%
  const b = col({ id: 'b', name: 'Beta', tcgDate: '2024-01-01', cards: [card({ owned: true, price: 50 })] }); // 100%
  const c = col({ id: 'c', name: 'Gamma', tcgDate: '2010-01-01', cards: [card(), card(), card()] }); // 0%

  it('sorts by newest, A–Z, most complete, and recently opened', () => {
    expect(sortCollections([a, b, c], 'newest').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(sortCollections([b, a, c], 'az').map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(sortCollections([a, b, c], 'most').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(sortCollections([a, b, c], 'opened', [{ id: 'c', at: '2' }, { id: 'a', at: '1' }]).map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });

  it('pins float to the top in pin order, then the rest follow the sort', () => {
    expect(pinThenSort([a, b, c], ['c', 'b'], 'az').map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });

  it('progress filters and group chips leave unmatched sets out', () => {
    expect(filterBrowse([a, b, c], { progress: 'none' }).map((x) => x.id)).toEqual(['c']);
    expect(filterBrowse([a, b, c], { progress: 'done' }).map((x) => x.id)).toEqual(['b']);
    expect(progressBucket(a)).toBe('in');
    const binder = col({ id: 'pb', name: 'Personal Binder', kind: 'binder' });
    expect(filterBrowse([a, binder], { group: 'binder' }).map((x) => x.id)).toEqual(['pb']);
  });

  it('keeps five recents, a pin toggle, and merges browse on sync', () => {
    let r = pushRecent([], 'a', '1');
    r = pushRecent(r, 'b', '2');
    r = pushRecent(r, 'c', '3');
    r = pushRecent(r, 'd', '4');
    r = pushRecent(r, 'e', '5');
    r = pushRecent(r, 'f', '6');
    r = pushRecent(r, 'b', '7');
    expect(r.map((x) => x.id)).toEqual(['b', 'f', 'e', 'd', 'c']);
    expect(togglePinList(['a'], 'b')).toEqual(['a', 'b']);
    expect(togglePinList(['a', 'b'], 'a')).toEqual(['b']);
    const merged = mergeBrowse({ sort: 'az', pins: ['a'], recents: [{ id: 'a', at: '1' }] }, { view: 'list', pins: ['b'], recents: [{ id: 'c', at: '9' }] }, true);
    expect(merged?.sort).toBe('az');
    expect(merged?.view).toBe('list');
    expect(merged?.pins).toEqual(['a', 'b']);
    expect(merged?.recents?.map((x) => x.id)).toEqual(['c', 'a']);
  });

  it('round-trips browse in a backup and through a reducer pin/recent', () => {
    const raw = { version: 1, trunks: [], collections: [col({ id: 'a', name: 'Alpha' })], browse: { sort: 'az', view: 'list', pins: ['a'], recents: [{ id: 'a', at: 't' }] }, futureField: 'keep' };
    const back = parseBackup(raw);
    expect(back.browse).toMatchObject({ sort: 'az', view: 'list', pins: ['a'] });
    let s = reducer({ data: { version: 1, trunks: [], updatedAt: 'x', collections: [col({ id: 'a', name: 'Alpha' }), col({ id: 'b', name: 'Beta' })] } as AppData, loaded: true, notice: null }, { type: 'togglePin', id: 'b' } as Parameters<typeof reducer>[1]);
    expect(s.data.browse?.pins).toEqual(['b']);
    s = reducer(s, { type: 'touchRecent', id: 'a' } as Parameters<typeof reducer>[1]);
    expect(s.data.browse?.recents?.[0].id).toBe('a');
    const other: AppData = { version: 1, trunks: [], updatedAt: 'y', collections: s.data.collections, browse: { pins: ['a'], recents: [{ id: 'b', at: 'z' }] } };
    const m = mergeAppData(s.data, other);
    expect(m.browse?.pins).toEqual(expect.arrayContaining(['a', 'b']));
  });
});
