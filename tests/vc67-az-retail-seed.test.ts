import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { guardCollectionRows } from '../src/lib/catalog';
import { seedAzRetailRows, AZ_RETAIL_SEED_ROWS } from '../src/lib/az-retail-seed';
import { foldAz, catalogCodeMap } from '../src/lib/binder-dedupe';
import { mergeAppData } from '../src/lib/sync';
import { parseBackup } from '../src/lib/backup';
import { foldName } from '../src/lib/name-search';
import { baseCardName } from '../src/lib/search-popup';
import type { AppData, Card } from '../src/lib/types';

const REAL = '/tmp/az-audit/collection-now.json';
const load = (): AppData => JSON.parse(fs.readFileSync(REAL, 'utf8')) as AppData;
const AZ = 'special-binder-a-z';
const azOf = (d: AppData) => d.collections.find((c) => c.id === AZ)!;
const seeded = (d: AppData) => azOf(d).cards.filter((c) => c.id.includes(':azclassic-'));
const nk = (n: string) => foldName(baseCardName(n));
const T1 = '2026-12-27T05:30:00.000Z';
const T2 = '2026-12-27T06:00:00.000Z';

describe('vc67 missing retail cards seeded into Special Binder (A-Z)', () => {
  it('seed file has exactly 275 unique cards, including Lord of D. and The Flute of Summoning Dragon', () => {
    expect(AZ_RETAIL_SEED_ROWS).toHaveLength(275);
    expect(new Set(AZ_RETAIL_SEED_ROWS.map((r) => nk(r.name))).size).toBe(275);
    expect(AZ_RETAIL_SEED_ROWS.find((r) => r.name === 'Lord of D.')?.number).toBe('SDK-041');
    expect(AZ_RETAIL_SEED_ROWS.find((r) => r.name === 'The Flute of Summoning Dragon')?.number).toBe('SDK-042');
    // Beat vc67 blocker: these 4 are printed in tracked set Maze of Machines (MZMC, 2027-03-19), so they have a checkbox there.
    const mzmc = ['WSUP-EN035', 'MVP1-EN039', 'MVP1-EN040', 'LED9-EN034'];
    const mzmcNames = ['Ghostrick Angel of Mischief', 'Crimson Nova the Dark Cubic Lord', 'Crimson Nova Trinity the Dark Cubic Lord', 'Marincess Aqua Argonaut'];
    const rawSeed = JSON.parse(fs.readFileSync('src/data/az-retail-missing-rows.json', 'utf8')) as Array<{ number: string; name: string }>;
    expect(rawSeed).toHaveLength(275);
    for (const n of mzmc) expect(rawSeed.some((r) => r.number === n)).toBe(false);
    for (const n of mzmcNames) expect(rawSeed.some((r) => nk(r.name) === nk(n))).toBe(false);
    for (const r of AZ_RETAIL_SEED_ROWS) {
      expect(r.number && r.name && r.rarity && r.set && r.note).toBeTruthy();
      expect(['New', 'European & Oceanian debut']).not.toContain(r.rarity);
      expect(r.number.startsWith('DT')).toBe(false);
    }
  });

  it('adds all 275 to Devin\'s live data once, after the last binder slot, and is idempotent', () => {
    const before = load();
    const azBefore = azOf(before);
    const g = guardCollectionRows(before);
    const rows = seeded(g);
    expect(rows).toHaveLength(275);
    expect(azOf(g).cards).toHaveLength(azBefore.cards.length + 275);
    expect(g.azRetailSeededAt).toBeTruthy();
    const lord = rows.find((c) => c.name === 'Lord of D.')!;
    expect(lord.number).toBe('SDK-041');
    expect(lord.owned).toBe(false);
    const lastBefore = Math.max(...azBefore.cards.map((c) => (c.page ? (c.page - 1) * 9 + (c.slot ?? 0) : 0)));
    for (const r of rows) expect((r.page! - 1) * 9 + r.slot!).toBeGreaterThan(lastBefore);
    const slots = rows.map((r) => (r.page! - 1) * 9 + r.slot!);
    expect(new Set(slots).size).toBe(275);
    // no duplicate names in A-Z
    const names = azOf(g).cards.map((c) => nk(c.name));
    const seedNames = new Set(rows.map((c) => nk(c.name)));
    expect(names.filter((n) => seedNames.has(n))).toHaveLength(275);
    // other collections untouched, owned count unchanged
    // Justice Hunters gains its 2 MAMO tracked-set rows from the existing vc63 step.
    for (const c of before.collections) if (c.id !== AZ && c.id !== 'justice-hunters') expect(g.collections.find((x) => x.id === c.id)).toEqual(c);
    const twice = guardCollectionRows(g);
    expect(seeded(twice)).toHaveLength(275);
    expect(azOf(twice).cards).toHaveLength(azOf(g).cards.length);
    expect(twice.azRetailSeededAt).toBe(g.azRetailSeededAt);
  });

  it('survives the A-Z launch cleanup (foldAz) with the YGOPRODeck catalog', () => {
    const g = guardCollectionRows(load());
    const db = JSON.parse(fs.readFileSync('/workspace/yugioh-sets/cardinfo.json', 'utf8'));
    const infos = ((db.data ?? db) as Array<{ name: string; card_sets?: Array<{ set_code: string; set_name: string; set_rarity: string }> }>).map((c) => ({
      name: c.name,
      printings: (c.card_sets ?? []).map((p) => ({ setCode: p.set_code, setName: p.set_name, rarity: p.set_rarity })),
    }));
    const f = foldAz(g, T2, catalogCodeMap(infos as never));
    expect(seeded(f)).toHaveLength(275);
  });

  it('skips a card already in A-Z, held in another collection, or removed from A-Z before', () => {
    const base = load();
    const az = azOf(base);
    const withAzRow: AppData = { ...base, collections: base.collections.map((c) => (c.id === AZ ? { ...c, cards: [...c.cards, { id: 'x1', number: 'RA01-EN001', name: 'Lord of D.', rarity: 'Common', price: 1, owned: true } as Card] } : c)) };
    const a = seedAzRetailRows(withAzRow, T1);
    expect(seeded(a).some((c) => c.name === 'Lord of D.')).toBe(false);
    expect(seeded(a)).toHaveLength(274);

    const pb = base.collections.find((c) => c.id === 'personal-binder')!;
    const withOther: AppData = { ...base, collections: base.collections.map((c) => (c.id === pb.id ? { ...c, cards: [...c.cards, { id: 'x2', number: 'SDK-042', name: 'The Flute of Summoning Dragon', rarity: 'Super Rare', price: 1, owned: true } as Card] } : c)) };
    const b = seedAzRetailRows(withOther, T1);
    expect(seeded(b).some((c) => c.name === 'The Flute of Summoning Dragon')).toBe(false);
    expect(seeded(b)).toHaveLength(274);

    const withTomb: AppData = { ...base, collections: base.collections.map((c) => (c.id === AZ ? { ...c, removed: [...(c.removed ?? []), { key: 'bpt-004|lord of d.', at: '2026-12-20T00:00:00.000Z' }] } : c)) };
    const t = seedAzRetailRows(withTomb, T1);
    expect(seeded(t).some((c) => c.name === 'Lord of D.')).toBe(false);
    expect(seeded(t)).toHaveLength(274);
    expect(az.cards.length).toBe(azOf(base).cards.length);
  });

  it('a row deleted by hand after seeding stays deleted; a sync with a pre-seeding copy does not drop the rows', () => {
    const before = load();
    const g = guardCollectionRows(before);
    const lord = seeded(g).find((c) => c.name === 'Lord of D.')!;
    const key = (lord.number + '|' + lord.name).toLowerCase();
    const deleted: AppData = { ...g, collections: g.collections.map((c) => (c.id === AZ ? { ...c, cards: c.cards.filter((x) => x !== lord), removed: [...(c.removed ?? []), { key, at: T2 }] } : c)) };
    const after = guardCollectionRows(deleted);
    expect(seeded(after).some((c) => c.name === 'Lord of D.')).toBe(false);
    expect(seeded(after)).toHaveLength(274);

    const merged = guardCollectionRows(mergeAppData(g, before));
    expect(seeded(merged)).toHaveLength(275);
    const mergedDeleted = guardCollectionRows(mergeAppData(after, before));
    expect(seeded(mergedDeleted).some((c) => c.name === 'Lord of D.')).toBe(false);

    const parsed = parseBackup(JSON.parse(JSON.stringify(g)));
    expect(parsed.azRetailSeededAt).toBe(g.azRetailSeededAt);
  });
});
