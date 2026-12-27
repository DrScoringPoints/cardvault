import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { guardCollectionRows } from '../src/lib/catalog';
import { mergeAppData } from '../src/lib/sync';
import { parseBackup } from '../src/lib/backup';
import { reducer } from '../src/lib/useStore';
import type { AppData } from '../src/lib/types';

const REAL = '/workspace/cv-vc62-data/collection.json';
const load = (): AppData => JSON.parse(fs.readFileSync(REAL, 'utf8')) as AppData;
const az = (d: AppData) => d.collections.find((c) => c.id === 'special-binder-a-z')!;
const ownedRows = (d: AppData) => d.collections.reduce((n, c) => n + c.cards.filter((x) => x.owned).length, 0);
const mamo = (d: AppData) => az(d).cards.filter((c) => c.number.startsWith('MAMO'));
const dupes = (d: AppData) => { const a = az(d); return a.cards.length - new Set(a.cards.map((c) => (c.number + '|' + c.name).toLowerCase())).size; };

describe('vc63 MAMO rows survive sync with an unmigrated copy', () => {
  it('both merge directions, repeat merges and reload keep A-Z at 1,210 + 275 seeded / 48 owned and 1,065 owned rows', () => {
    const orig = load();
    const mig = guardCollectionRows(orig);
    expect(az(mig).cards).toHaveLength(1210 + 275);
    const check = (d: AppData) => {
      expect(az(d).cards.length).toBe(1210 + 275);
      expect(az(d).cards.filter((c) => c.owned).length).toBe(48);
      expect(mamo(d).length).toBe(37);
      expect(ownedRows(d)).toBe(1065);
      expect(dupes(d)).toBe(0);
      expect(d.collections.some((c) => c.id === 'magnificent-monsters')).toBe(false);
    };
    check(mig);
    const a = guardCollectionRows(mergeAppData(mig, orig));
    check(a);
    const b = guardCollectionRows(mergeAppData(orig, mig));
    check(b);
    let r = a;
    for (let i = 0; i < 3; i++) r = guardCollectionRows(mergeAppData(i % 2 ? orig : r, i % 2 ? r : orig));
    check(r);
    check(guardCollectionRows(mergeAppData(a, b)));
    check(guardCollectionRows(parseBackup(JSON.parse(JSON.stringify(r)))));
    check(guardCollectionRows(mig));
  });

  it('a needed MAMO row deleted by hand after the migration stays deleted, also after syncing with an old copy', () => {
    const orig = load();
    const mig = guardCollectionRows(orig);
    const victim = mamo(mig).find((c) => !c.owned)!;
    const later = new Date(Date.parse(mig.azOnlyMigratedAt!) + 3600_000).toISOString();
    const key = (victim.number + '|' + victim.name).toLowerCase();
    const deleted: AppData = { ...mig, collections: mig.collections.map((c) => (c.id === az(mig).id ? { ...c, cards: c.cards.filter((x) => x !== victim), removed: [...(c.removed ?? []), { key, at: later }] } : c)) };
    expect(az(guardCollectionRows(deleted)).cards.length).toBe(1209 + 275);
    expect(az(guardCollectionRows(mergeAppData(guardCollectionRows(deleted), orig))).cards.length).toBe(1209 + 275);
  });

  it('Dracotail Lukias and K9-17 Izuna are needed rows in Justice Hunters, not lost', () => {
    const mig = guardCollectionRows(load());
    const j = mig.collections.find((c) => c.id === 'justice-hunters')!;
    expect(j.cards.find((c) => c.name === 'Dracotail Lukias')).toMatchObject({ number: 'JUSH-EN001', owned: false });
    expect(j.cards.find((c) => c.name === 'K9-17 Izuna')).toMatchObject({ number: 'JUSH-EN031', owned: false });
    expect(j.cards.length).toBe(33);
    const again = guardCollectionRows(mig);
    expect(again.collections.find((c) => c.id === 'justice-hunters')!.cards.length).toBe(33);
    expect(az(mig).cards.some((c) => /Lukias|Izuna/.test(c.name))).toBe(false);
  });
});

describe('vc63 Personal Binder remove deletes the slot for good', () => {
  it('removeCard drops the row, leaves no needed row, and survives reload and sync with an older copy', () => {
    const mig = guardCollectionRows(load());
    const pb = mig.collections.find((c) => c.id === 'personal-binder')!;
    const card = pb.cards.find((c) => c.owned)!;
    const st = { data: mig, loaded: true, notice: null } as unknown as Parameters<typeof reducer>[0];
    const next = reducer(st, { type: 'removeCard', collectionId: pb.id, cardId: card.id, rowKey: (card.number + '|' + card.name).toLowerCase() } as never).data;
    const pb2 = next.collections.find((c) => c.id === 'personal-binder')!;
    expect(pb2.cards.length).toBe(pb.cards.length - 1);
    expect(pb2.cards.some((c) => c.id === card.id)).toBe(false);
    expect(pb2.cards.filter((c) => c.name === card.name && c.number === card.number).length).toBe(pb.cards.filter((c) => c.name === card.name && c.number === card.number).length - 1);
    const reloaded = guardCollectionRows(parseBackup(JSON.parse(JSON.stringify(next))));
    expect(reloaded.collections.find((c) => c.id === 'personal-binder')!.cards.some((c) => c.id === card.id)).toBe(false);
    for (const m of [mergeAppData(next, mig), mergeAppData(mig, next)]) {
      const g = guardCollectionRows(m);
      expect(g.collections.find((c) => c.id === 'personal-binder')!.cards.some((c) => c.number === card.number && c.name === card.name)).toBe(false);
    }
  });
});
