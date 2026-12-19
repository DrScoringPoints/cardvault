import { describe, expect, it } from 'vitest';
import { enterCollectionMatch, matchCollectionNames, matchSets, searchCollections } from '../src/lib/set-search';
import type { Collection } from '../src/lib/types';

const col = (p: Partial<Collection> & Pick<Collection, 'id' | 'name' | 'kind'>): Collection => ({ source: 'test', cards: [], ...p });

describe('collection name search in the search bar (1.0.5.6)', () => {
  const list: Collection[] = [
    col({ id: 'magnificent-maestros', name: 'Magnificent Maestros', kind: 'set', setCode: 'MAMS' }),
    col({ id: 'magnificent-mavens', name: 'Magnificent Mavens', kind: 'set', setCode: 'MAMA' }),
    col({ id: 'maze-of-muertos', name: 'Maze of Muertos', kind: 'set', setCode: 'MZMU' }),
    col({ id: 'maze-of-memories', name: 'Maze of Memories', kind: 'set', setCode: 'MAZE' }),
    col({ id: 'beyond-the-brave', name: 'Beyond the Brave', kind: 'set', setCode: 'BETB' }),
    col({ id: 'trade-binder', name: 'Trade Binder', kind: 'binder' }),
  ];

  it('a word or the start of a word in the name matches, case-insensitively', () => {
    for (const q of ['maestros', 'Maestros', 'MAESTROS', 'maest']) {
      expect(matchCollectionNames(q, list).map((h) => h.id)).toEqual(['magnificent-maestros']);
    }
    expect(matchCollectionNames('maestros', list)[0]).toMatchObject({ name: 'Magnificent Maestros', setCode: 'MAMS', via: 'name' });
  });

  it('several matching collections are all listed, whole-word matches first', () => {
    expect(matchCollectionNames('magnif', list).map((h) => h.id)).toEqual(['magnificent-maestros', 'magnificent-mavens']);
    expect(matchCollectionNames('maze', list).map((h) => h.id)).toEqual(['maze-of-memories', 'maze-of-muertos']);
    expect(matchCollectionNames('maze muertos', list).map((h) => h.id)).toEqual(['maze-of-muertos']);
  });

  it('short queries (under 3 letters) and non-matching words give nothing', () => {
    expect(matchCollectionNames('ma', list)).toEqual([]);
    expect(matchCollectionNames('quetzalcoatl', list)).toEqual([]);
  });

  it('set-code search still works and comes first; no collection is listed twice', () => {
    expect(matchSets('BETB', list)[0].id).toBe('beyond-the-brave');
    expect(searchCollections('betb', list)[0]).toMatchObject({ id: 'beyond-the-brave', via: 'official' });
    expect(searchCollections('mams', list).map((h) => h.id)).toEqual(['magnificent-maestros']);
    expect(searchCollections('maestros', list).map((h) => h.id)).toEqual(['magnificent-maestros']);
  });

  it('Enter opens one unambiguous collection; several matches or a word start stay in the dropdown', () => {
    expect(enterCollectionMatch('BETB', list)?.id).toBe('beyond-the-brave');
    expect(enterCollectionMatch('maestros', list)?.id).toBe('magnificent-maestros');
    expect(enterCollectionMatch('Magnificent Maestros', list)?.id).toBe('magnificent-maestros');
    expect(enterCollectionMatch('maest', list)).toBeUndefined();
    expect(enterCollectionMatch('magnificent', list)).toBeUndefined();
    expect(enterCollectionMatch('maze', list)?.id).toBe('maze-of-memories'); // MAZE is also the set code of Maze of Memories
  });
});
