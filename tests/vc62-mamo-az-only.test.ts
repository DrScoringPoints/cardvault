import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { guardCollectionRows, applyCatalog } from '../src/lib/catalog';
import { migrateAzOnlySets } from '../src/lib/az-only-sets';
import { foldAz } from '../src/lib/binder-dedupe';
import { mergeAppData } from '../src/lib/sync';
import { parseBackup } from '../src/lib/backup';
import type { AppData } from '../src/lib/types';

const REAL = '/workspace/cv-vc62-data/collection.json';
const load = (): AppData => JSON.parse(fs.readFileSync(REAL, 'utf8')) as AppData;
const ownedCount = (d: AppData) => d.collections.reduce((n, c) => n + c.cards.filter((x) => x.owned).length + c.cards.reduce((m, x) => m + (x.extraOwned ?? []).filter((e) => !e.deleted).length, 0), 0);

describe('vc62 MAMO lives in Special Binder (A-Z)', () => {
  it('moves the MAMO set to trash and its cards into A-Z, losing nothing, and is idempotent', () => {
    const before = load();
    const mamo = before.collections.find((c) => c.id === 'magnificent-monsters')!;
    expect(mamo.cards.filter((c) => c.owned)).toHaveLength(6);
    const { data: once, report } = migrateAzOnlySets(before, '2026-12-25T23:00:00.000Z');
    console.log('REPORT', JSON.stringify(report, null, 1));
    expect(once.collections.some((c) => c.id === 'magnificent-monsters')).toBe(false);
    expect(once.trashed?.some((t) => t.id === 'magnificent-monsters')).toBe(true);
    expect(once.azOnlySetCodes).toContain('MAMO');
    const az = once.collections.find((c) => c.id === 'special-binder-a-z')!;
    const mamoRows = az.cards.filter((c) => c.number.startsWith('MAMO'));
    console.log('AZ MAMO rows', mamoRows.length, 'owned', mamoRows.filter((c) => c.owned).length, 'needed', mamoRows.filter((c) => !c.owned).length);
    expect(report.ownedMoved).toHaveLength(6);
    expect(ownedCount(once)).toBe(ownedCount(before));
    // every owned MAMO card keeps its owned printing
    for (const c of mamo.cards) expect(az.cards.some((x) => x.name === c.name && x.owned && x.ownedPrinting === c.ownedPrinting)).toBe(true);
    // other collections unchanged
    for (const c of before.collections) {
      if (c.id === 'magnificent-monsters' || c.id === 'special-binder-a-z') continue;
      // vc63: Justice Hunters gains Dracotail Lukias and K9-17 Izuna as needed rows (see vc63 tests).
      if (c.id === 'justice-hunters') continue;
      expect(once.collections.find((x) => x.id === c.id)).toEqual(c);
    }
    const twice = migrateAzOnlySets(once, '2026-12-25T23:05:00.000Z');
    expect(twice.data).toBe(once);
    const guarded = guardCollectionRows(before);
    expect(guarded.collections.some((c) => c.id === 'magnificent-monsters')).toBe(false);
    const folded = foldAz(guarded);
    const az2 = folded.collections.find((c) => c.id === 'special-binder-a-z')!;
    console.log('after guard+foldAz AZ MAMO rows', az2.cards.filter((c) => c.number.startsWith('MAMO')).length, 'owned', az2.cards.filter((c) => c.number.startsWith('MAMO') && c.owned).length);
    expect(ownedCount(guarded)).toBe(ownedCount(before));
  });

  it('catalog sync does not bring MAMO back as a set, and a remote copy with MAMO is migrated after merge', () => {
    const migrated = guardCollectionRows(load());
    const sets = [{ name: 'Magnificent Monsters', code: 'MAMO', count: 126, tcgDate: '2026-09-04' }, { name: 'Magnificent Mavens', code: 'MAMA', count: 100, tcgDate: '2023-01-01' }];
    const res = applyCatalog({ ...migrated, collections: migrated.collections.filter((c) => c.id !== 'magnificent-mavens') }, sets, { badgeNew: true, previousCodes: [] });
    expect(res.data.collections.some((c) => /magnificent monsters/i.test(c.name))).toBe(false);
    const remote = load();
    const merged = guardCollectionRows(mergeAppData(migrated, remote));
    expect(merged.collections.some((c) => c.id === 'magnificent-monsters')).toBe(false);
    expect(ownedCount(merged)).toBe(ownedCount(remote));
    const parsed = parseBackup(JSON.parse(JSON.stringify(migrated)));
    expect(parsed.azOnlySetCodes).toContain('MAMO');
  });
});
