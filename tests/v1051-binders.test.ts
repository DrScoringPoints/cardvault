import { describe, expect, it } from 'vitest';
import { parseBackup } from '../src/lib/backup';
import { backupDocument } from '../src/lib/backup';
import { assignBinder, binderNames, binderStats, groupSetsByBinder, pruneEmptyTrunks, renameBinder, visibleNoneBinderSets } from '../src/lib/binders';
import { compactForSync, mergeAppData } from '../src/lib/sync';
import type { AppData, Card, Collection, Trunk } from '../src/lib/types';
import { reducer } from '../src/lib/useStore';

const card = (p: Partial<Card> & Pick<Card, 'id' | 'name'>): Card => ({
  number: 'X-001', rarity: 'Common', price: 1, owned: false, ...p,
});

const col = (p: Partial<Collection> & Pick<Collection, 'id' | 'name'>): Collection => ({
  kind: 'set', source: 'test', cards: [], ...p,
});

const doc = (p: Partial<AppData> = {}): AppData => ({
  version: 1, collections: [], trunks: [], updatedAt: '2026-12-06T00:00:00.000Z', ...p,
});

const st = (data: AppData) => ({ data, loaded: true, notice: null });

describe('assign and clear a binder on a set', () => {
  const data = doc({
    collections: [
      col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', trunk: 'Trunk Vol. 1', pages: '1–8' }),
      col({ id: 'mrd', name: 'Metal Raiders', setCode: 'MRD' }),
    ],
    trunks: [{ name: 'Trunk Vol. 1', description: 'imported', sets: [{ name: 'Legend of Blue Eyes', code: 'LOB', pages: '1–8' }] }],
  });

  it('keeps imported trunk and pages as-is, and lists that binder', () => {
    expect(data.collections[0].trunk).toBe('Trunk Vol. 1');
    expect(data.collections[0].pages).toBe('1–8');
    expect(binderNames(data.trunks, data.collections)).toEqual(['Trunk Vol. 1']);
  });

  it('assigns an existing binder and optional pages, and records the set on the trunks list', () => {
    const next = assignBinder(data, 'mrd', 'Trunk Vol. 1', '9–16');
    const mrd = next.collections.find((c) => c.id === 'mrd')!;
    expect(mrd.trunk).toBe('Trunk Vol. 1');
    expect(mrd.pages).toBe('9–16');
    const trunk = next.trunks.find((t) => t.name === 'Trunk Vol. 1')!;
    expect(trunk.sets.map((s) => s.name)).toEqual(['Legend of Blue Eyes', 'Metal Raiders']);
    expect(trunk.sets.find((s) => s.name === 'Metal Raiders')?.pages).toBe('9–16');
  });

  it('creates a new binder name and can later pick the same spelling from the list', () => {
    const next = assignBinder(data, 'mrd', 'Core Binder', '1–4');
    expect(next.collections.find((c) => c.id === 'mrd')?.trunk).toBe('Core Binder');
    expect(binderNames(next.trunks, next.collections)).toEqual(['Trunk Vol. 1', 'Core Binder']);
    const again = assignBinder(next, 'lob', 'core binder', '5–8');
    expect(again.collections.find((c) => c.id === 'lob')?.trunk).toBe('Core Binder');
    expect(binderNames(again.trunks, again.collections)).toEqual(['Core Binder']);
    expect(again.trunks.find((t) => t.name === 'Trunk Vol. 1')).toBeUndefined();
  });

  it('clears the binder and pages on a set', () => {
    const next = assignBinder(data, 'lob', null);
    const lob = next.collections.find((c) => c.id === 'lob')!;
    expect(lob.trunk).toBeUndefined();
    expect(lob.pages).toBeUndefined();
    expect(next.trunks.find((t) => t.name === 'Trunk Vol. 1')).toBeUndefined();
  });

  it('works through the reducer', () => {
    let s = reducer(st(data), { type: 'setBinder', id: 'mrd', binder: 'Trunk Vol. 1', pages: '9–16' });
    expect(s.data.collections.find((c) => c.id === 'mrd')?.trunk).toBe('Trunk Vol. 1');
    s = reducer(s, { type: 'setBinder', id: 'mrd', binder: null });
    expect(s.data.collections.find((c) => c.id === 'mrd')?.trunk).toBeUndefined();
  });
});

describe('rename a binder', () => {
  const data = doc({
    collections: [
      col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', trunk: 'Trunk Vol. 1', pages: '1–8' }),
      col({ id: 'mrd', name: 'Metal Raiders', setCode: 'MRD', trunk: 'Trunk Vol. 1', pages: '9–16' }),
      col({ id: 'srl', name: 'Spell Ruler', setCode: 'SRL' }),
    ],
    trunks: [{ name: 'Trunk Vol. 1', sets: [
      { name: 'Legend of Blue Eyes', code: 'LOB', pages: '1–8' },
      { name: 'Metal Raiders', code: 'MRD', pages: '9–16' },
    ] }],
  });

  it('renames the binder and every set in it follows', () => {
    const next = renameBinder(data, 'Trunk Vol. 1', 'Core Binder');
    expect(next.collections.filter((c) => c.trunk === 'Core Binder').map((c) => c.id)).toEqual(['lob', 'mrd']);
    expect(next.collections.find((c) => c.id === 'srl')?.trunk).toBeUndefined();
    expect(next.trunks.map((t) => t.name)).toEqual(['Core Binder']);
    expect(next.collections.find((c) => c.id === 'lob')?.pages).toBe('1–8');
  });

  it('works through the reducer', () => {
    const s = reducer(st(data), { type: 'renameBinder', from: 'Trunk Vol. 1', to: 'Core Binder' });
    expect(s.data.collections.filter((c) => c.trunk === 'Core Binder')).toHaveLength(2);
  });
});

describe('Binders view grouping', () => {
  it('lists named binders with their sets, then No binder', () => {
    const collections: Collection[] = [
      col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', trunk: 'Trunk Vol. 1', cards: [card({ id: '1', name: 'A', owned: true }), card({ id: '2', name: 'B' })] }),
      col({ id: 'mrd', name: 'Metal Raiders', setCode: 'MRD', trunk: 'Trunk Vol. 1' }),
      col({ id: 'srl', name: 'Spell Ruler', setCode: 'SRL' }),
      col({ id: 'az', name: 'Special Binder (A-Z)', kind: 'binder' }),
    ];
    const trunks: Trunk[] = [{ name: 'Trunk Vol. 1', description: 'first', sets: [] }];
    const groups = groupSetsByBinder(collections, trunks);
    expect(groups.map((g) => g.title)).toEqual(['Trunk Vol. 1', 'No binder']);
    expect(groups[0].cols.map((c) => c.id)).toEqual(['lob', 'mrd']);
    expect(groups[1].cols.map((c) => c.id)).toEqual(['srl']);
    const st = binderStats(groups[0].cols);
    expect(st.sets).toBe(2);
    expect(st.owned).toBe(1);
    expect(st.total).toBe(2);
  });
});

describe('sync merge and backup round-trip', () => {
  const local = doc({
    updatedAt: '2026-12-07T04:00:00.000Z',
    collections: [
      col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', trunk: 'Trunk Vol. 1', pages: '1–8', updatedAt: '2026-12-07T04:00:00.000Z' }),
      col({ id: 'mrd', name: 'Metal Raiders', setCode: 'MRD', updatedAt: '2026-12-07T03:00:00.000Z' }),
    ],
    trunks: [{ name: 'Trunk Vol. 1', sets: [{ name: 'Legend of Blue Eyes', code: 'LOB', pages: '1–8' }] }],
  });

  it('keeps a newer assign, and a newer clear wins over an older trunk', () => {
    const remoteAssign = doc({
      updatedAt: '2026-12-07T05:00:00.000Z',
      collections: [
        col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', updatedAt: '2026-12-07T03:00:00.000Z' }),
        col({ id: 'mrd', name: 'Metal Raiders', setCode: 'MRD', trunk: 'Core Binder', pages: '2–3', updatedAt: '2026-12-07T05:00:00.000Z' }),
      ],
      trunks: [{ name: 'Core Binder', sets: [{ name: 'Metal Raiders', code: 'MRD', pages: '2–3' }] }],
    });
    const assigned = mergeAppData(local, remoteAssign);
    expect(assigned.collections.find((c) => c.id === 'lob')?.trunk).toBe('Trunk Vol. 1');
    expect(assigned.collections.find((c) => c.id === 'mrd')?.trunk).toBe('Core Binder');
    expect(assigned.collections.find((c) => c.id === 'mrd')?.pages).toBe('2–3');

    const remoteClear = doc({
      updatedAt: '2026-12-07T05:00:00.000Z',
      collections: [
        col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', updatedAt: '2026-12-07T05:00:00.000Z' }),
        col({ id: 'mrd', name: 'Metal Raiders', setCode: 'MRD', updatedAt: '2026-12-07T03:00:00.000Z' }),
      ],
      trunks: [],
    });
    const cleared = mergeAppData(local, remoteClear);
    expect(cleared.collections.find((c) => c.id === 'lob')?.trunk).toBeUndefined();
    expect(cleared.collections.find((c) => c.id === 'lob')?.pages).toBeUndefined();
  });

  it('round-trips binders through compact sync and parseBackup', () => {
    const named = assignBinder(local, 'mrd', 'Core Binder', '9–16');
    const raw = JSON.parse(JSON.stringify(compactForSync(named)));
    const back = parseBackup(raw);
    expect(back.collections.find((c) => c.id === 'lob')?.trunk).toBe('Trunk Vol. 1');
    expect(back.collections.find((c) => c.id === 'lob')?.pages).toBe('1–8');
    expect(back.collections.find((c) => c.id === 'mrd')?.trunk).toBe('Core Binder');
    expect(back.collections.find((c) => c.id === 'mrd')?.pages).toBe('9–16');
    expect(back.trunks.map((t) => t.name).sort()).toEqual(['Core Binder', 'Trunk Vol. 1']);
  });
});

describe('No binder lists only started sets until Show all (nit 1)', () => {
  it('hides unstarted official catalog sets by default', () => {
    const started = col({
      id: 'srl', name: 'Spell Ruler', setCode: 'SRL',
      cards: [card({ id: '1', name: 'A', owned: true }), card({ id: '2', name: 'B' })],
    });
    const empty = col({ id: 'mrd', name: 'Metal Raiders', setCode: 'MRD', officialCount: 100, cards: [card({ id: '3', name: 'C' })] });
    const catalog: Collection[] = [started, empty, ...Array.from({ length: 5 }, (_, i) => col({ id: `z${i}`, name: `Set ${i}`, officialCount: 50 }))];
    const groups = groupSetsByBinder(catalog, []);
    expect(groups).toHaveLength(1);
    expect(groups[0].none).toBe(true);
    expect(groups[0].cols).toHaveLength(7);
    expect(visibleNoneBinderSets(groups[0].cols, false).map((c) => c.id)).toEqual(['srl']);
    expect(visibleNoneBinderSets(groups[0].cols, true)).toHaveLength(7);
  });
});

describe('sets inside a binder follow trunks page order (nit 2)', () => {
  it('lists COTD, then MAMS, then BETB, not alphabetical order', () => {
    const collections: Collection[] = [
      col({ id: 'betb', name: 'Beyond the Brave', setCode: 'BETB', trunk: 'Trunk Vol. 1', pages: '27-38' }),
      col({ id: 'cotd', name: 'Code of the Duelist', setCode: 'COTD', trunk: 'Trunk Vol. 1', pages: '1-12' }),
      col({ id: 'mams', name: 'Magnificent Maestros', setCode: 'MAMS', trunk: 'Trunk Vol. 1', pages: '13-26' }),
    ];
    const trunks: Trunk[] = [{
      name: 'Trunk Vol. 1',
      sets: [
        { name: 'Code of the Duelist', code: 'COTD', pages: '1-12' },
        { name: 'Magnificent Maestros', code: 'MAMS', pages: '13-26' },
        { name: 'Beyond the Brave', code: 'BETB', pages: '27-38' },
      ],
    }];
    const groups = groupSetsByBinder(collections, trunks);
    expect(groups[0].cols.map((c) => c.setCode)).toEqual(['COTD', 'MAMS', 'BETB']);
  });

  it('falls back to starting page when the trunks list has no set order', () => {
    const collections: Collection[] = [
      col({ id: 'betb', name: 'Beyond the Brave', setCode: 'BETB', trunk: 'Trunk Vol. 1', pages: '27–38' }),
      col({ id: 'cotd', name: 'Code of the Duelist', setCode: 'COTD', trunk: 'Trunk Vol. 1', pages: '1-12' }),
      col({ id: 'mams', name: 'Magnificent Maestros', setCode: 'MAMS', trunk: 'Trunk Vol. 1', pages: '13-26' }),
    ];
    const groups = groupSetsByBinder(collections, [{ name: 'Trunk Vol. 1', sets: [] }]);
    expect(groups[0].cols.map((c) => c.setCode)).toEqual(['COTD', 'MAMS', 'BETB']);
  });
});

describe('empty binders are removed (nit 3)', () => {
  it('drops a trunk when its last set is cleared, and does not export it', () => {
    const data = doc({
      collections: [col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', trunk: 'QA Test Binder', pages: '1-8' })],
      trunks: [{ name: 'QA Test Binder', sets: [{ name: 'Legend of Blue Eyes', code: 'LOB', pages: '1-8' }] }],
    });
    const cleared = assignBinder(data, 'lob', null);
    expect(cleared.trunks).toEqual([]);
    expect(binderNames(cleared.trunks, cleared.collections)).toEqual([]);
    const exported = backupDocument(cleared);
    expect(exported.trunks).toEqual([]);
    expect(compactForSync(cleared).trunks).toEqual([]);
  });

  it('does not revive an empty trunk on merge unless a collection still points at it', () => {
    const empty = doc({
      updatedAt: '2026-12-07T05:00:00.000Z',
      collections: [col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', updatedAt: '2026-12-07T05:00:00.000Z' })],
      trunks: [{ name: 'QA Test Binder', sets: [] }],
    });
    const remote = doc({
      updatedAt: '2026-12-07T04:00:00.000Z',
      collections: [col({ id: 'lob', name: 'Legend of Blue Eyes', setCode: 'LOB', updatedAt: '2026-12-07T04:00:00.000Z' })],
      trunks: [],
    });
    const merged = mergeAppData(empty, remote);
    expect(merged.trunks.find((t) => t.name === 'QA Test Binder')).toBeUndefined();
    expect(pruneEmptyTrunks([{ name: 'QA Test Binder', sets: [] }], empty.collections)).toEqual([]);

    const stillPointing = doc({
      updatedAt: '2026-12-07T06:00:00.000Z',
      collections: [col({ id: 'lob', name: 'Legend of Blue Eyes', trunk: 'QA Test Binder', updatedAt: '2026-12-07T06:00:00.000Z' })],
      trunks: [{ name: 'QA Test Binder', sets: [] }],
    });
    const kept = mergeAppData(stillPointing, remote);
    expect(kept.trunks.map((t) => t.name)).toEqual(['QA Test Binder']);
  });
});

