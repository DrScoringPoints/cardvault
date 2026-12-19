import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { mergeAppData, compactForSync } from '../src/lib/sync';
import { reducer } from '../src/lib/useStore';
import { groupSetsByBinder, pruneEmptyTrunks, standaloneBinders, isPersonalBinder, assignBinder } from '../src/lib/binders';
import { KNOWN_TRUNKS_BEFORE_WIPE, repairBinders } from '../src/lib/binder-recovery';
import type { AppData, Collection } from '../src/lib/types';

/** Shape of Devin's real cardvault-data (commit efbd1f09, Dec 18 11:35 PM CT): 4 binders, only 4 sets carry their own binder field. */
const trunkSets: Array<[string, string, string]> = [
  ['Code of the Duelist', 'COTD', ''], ['Beyond the Brave', 'BETB', ''], ['Magnificent Maestros', 'MAMS', 'Trunk Vol. 1'],
  ["Duelist's Advance", 'DUAD', ''], ['Tactical Masters', 'TAMA', 'Trunk Vol. 2'],
  ['Invasion of Chaos', 'IOC', ''], ['Blazing Dominion', 'BLZD', ''], ['The Infinite Forbidden', 'INFO', 'Trunk Vol. 3 – Dragon'], ['Chaos Origins', 'CORI', ''], ['Burst Protocol', 'BPRO', ''],
  ["Pharaoh's Servant", 'PSV', ''], ['Justice Hunters', 'JUSH', ''], ['Maze of Muertos', 'MZMU', 'Vol 4'],
];
const idOf = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function setCol(name: string, code: string, trunk = '', at = '2026-12-19T05:35:09.000Z'): Collection {
  return { id: idOf(name), name, kind: 'set', source: 'YGOPRODeck', setCode: code, cards: [], updatedAt: at, ...(trunk ? { trunk } : {}) } as Collection;
}

function syncedBefore(): AppData {
  const sets = trunkSets.map(([n, c, t]) => setCol(n, c, t));
  const unassigned = [setCol('Photon Hypernova', 'PHHY'), setCol('Legend of Blue Eyes White Dragon', 'LOB')];
  return {
    version: 1,
    collections: [
      ...sets, ...unassigned,
      { id: 'special-binder-a-z', name: 'Special Binder (A-Z)', kind: 'binder', source: 'sheet', cards: [], updatedAt: '2026-12-19T05:32:11.268Z' } as Collection,
      { id: 'personal-binder', name: 'Personal Binder', kind: 'binder', source: 'sheet', cards: [], updatedAt: '2026-12-19T05:32:11.270Z' } as Collection,
    ],
    trunks: JSON.parse(JSON.stringify(KNOWN_TRUNKS_BEFORE_WIPE)),
    updatedAt: '2026-12-19T05:35:09.956Z',
  };
}

/** Fresh 1.0.5.14 install: catalog sets only, nothing assigned, no binders list, newer timestamps. */
function freshInstallCatalog(): AppData {
  const at = '2026-12-19T06:48:30.000Z';
  return {
    version: 1,
    collections: [...trunkSets.map(([n, c]) => setCol(n, c, '', at)), setCol('Photon Hypernova', 'PHHY', '', at)],
    trunks: [],
    updatedAt: at,
  };
}

describe('1.0.5.15 binders survive a fresh install + sync', () => {
  it('merging a fresh catalog copy with the synced data keeps all 4 binders and their sets', () => {
    const merged = mergeAppData(freshInstallCatalog(), syncedBefore());
    expect(merged.trunks.map((t) => t.name)).toEqual(['Trunk Vol. 1', 'Trunk Vol. 2', 'Trunk Vol. 3 – Dragon', 'Vol 4']);
    const groups = groupSetsByBinder(merged.collections, merged.trunks).filter((g) => !g.none);
    expect(groups.map((g) => [g.name, g.cols.length])).toEqual([['Trunk Vol. 1', 3], ['Trunk Vol. 2', 2], ['Trunk Vol. 3 – Dragon', 5], ['Vol 4', 3]]);
    const none = groupSetsByBinder(merged.collections, merged.trunks).find((g) => g.none);
    expect(none?.cols.map((c) => c.name).sort()).toEqual(['Legend of Blue Eyes White Dragon', 'Photon Hypernova']);
    // and the compact doc that gets pushed keeps them
    expect(compactForSync(merged).trunks.length).toBe(4);
  });

  it('pruneEmptyTrunks keeps a binder whose sets lost their own binder field', () => {
    const d = syncedBefore();
    const stripped = d.collections.map((c) => ({ ...c, trunk: undefined }));
    expect(pruneEmptyTrunks(d.trunks, stripped).length).toBe(4);
  });

  it('the wiped synced data (trunks [], nothing assigned) gets the 4 binders back on load, with Personal + A-Z listed', () => {
    const wiped: AppData = { ...syncedBefore(), trunks: [], collections: syncedBefore().collections.map((c) => ({ ...c, trunk: undefined, pages: undefined })) };
    const state = reducer({ data: wiped, loaded: false, notice: null } as any, { type: 'load', data: wiped } as any);
    expect(state.data.trunks.map((t) => t.name)).toEqual(['Trunk Vol. 1', 'Trunk Vol. 2', 'Trunk Vol. 3 – Dragon', 'Vol 4']);
    const groups = groupSetsByBinder(state.data.collections, state.data.trunks);
    expect(groups.filter((g) => !g.none).map((g) => g.cols.length)).toEqual([3, 2, 5, 3]);
    expect(standaloneBinders(state.data.collections).map((c) => c.id)).toEqual(['personal-binder', 'special-binder-a-z']);
  });

  it('applyRemote (sync result) also recovers wiped binders', () => {
    const wiped: AppData = { ...syncedBefore(), trunks: [], collections: syncedBefore().collections.map((c) => ({ ...c, trunk: undefined })) };
    const state = reducer({ data: wiped, loaded: true, notice: null } as any, { type: 'applyRemote', data: wiped } as any);
    expect(state.data.trunks.length).toBe(4);
  });

  it('does not invent binders for someone who never had them, and keeps an intentional unassign', () => {
    const none: AppData = { version: 1, collections: [setCol('Photon Hypernova', 'PHHY')], trunks: [], updatedAt: '' };
    expect(repairBinders(none).trunks).toEqual([]);
    const d = syncedBefore();
    const cleared = assignBinder(d, 'code-of-the-duelist', null);
    const repaired = repairBinders(cleared);
    const cotd = repaired.collections.find((c) => c.id === 'code-of-the-duelist')!;
    expect(cotd.trunk).toBeUndefined();
    const g = groupSetsByBinder(repaired.collections, repaired.trunks).find((x) => x.name === 'Trunk Vol. 1')!;
    expect(g.cols.map((c) => c.name)).not.toContain('Code of the Duelist');
  });

  it('Personal Binder is recognised for values and no progress bar; Binders tab lists both binders', () => {
    const d = syncedBefore();
    const personal = d.collections.find((c) => c.id === 'personal-binder')!;
    expect(isPersonalBinder(personal)).toBe(true);
    const bv = readFileSync('src/components/BindersView.tsx', 'utf8');
    expect(bv).toContain('standaloneBinders(state.data.collections)');
  });
});
