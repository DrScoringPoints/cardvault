import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AZ_ID, azOrder, foldAzIntoSets } from '../src/lib/az-binder';
import { parseBackup } from '../src/lib/backup';
import { ownedCopiesOf } from '../src/lib/extra-owned';
import { applyFilters, itemsOf } from '../src/lib/filter';
import { ygoPrintingId } from '../src/lib/printings';
import { rowKey } from '../src/lib/row-identity';
import { localCandidates, parseScanText, planScan, ScanGuard, scanTarget, type ScanCandidate } from '../src/lib/scan';
import { matchSets, matchSetsByName } from '../src/lib/set-search';
import { collectionWorth } from '../src/lib/stats';
import { compactForSync, mergeAppData, syncFingerprint } from '../src/lib/sync';
import type { AppData, Card, Collection } from '../src/lib/types';
import { reducer } from '../src/lib/useStore';

const T0 = '2026-12-01T00:00:00.000Z';
const app = (cols: Collection[]): AppData => ({ version: 1, collections: cols, trunks: [], updatedAt: T0 });
const set = (code: string, name: string, cards: Card[]): Collection => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: code, cardsLoaded: true, cards });
const az = (cards: Card[]): Collection => ({ id: AZ_ID, name: 'Special Binder (A-Z)', kind: 'binder', source: 'import', cards, updatedAt: T0 });
const card = (id: string, number: string, name: string, rarity: string, extra: Partial<Card> = {}): Card => ({ id, number, name, rarity, price: 1, owned: false, ...extra });
const st = (data: AppData) => ({ data, loaded: true, notice: null });

describe('Beat fix-first #2: only an exact read auto-adds', () => {
  it('reads clean codes as exact', () => {
    expect(parseScanText('MZMU-EN020')).toEqual({ code: 'MZMU-EN020', exact: true, raw: 'MZMU-EN020' });
    expect(parseScanText('Some text\nLOB-001 something')).toMatchObject({ code: 'LOB-001', exact: true });
    expect(parseScanText('ra04-en018')).toMatchObject({ code: 'RA04-EN018', exact: true });
    expect(parseScanText('MZMU–EN020')).toMatchObject({ code: 'MZMU-EN020', exact: true }); // en dash is the same dash
  });
  it('marks any corrected read as not exact', () => {
    expect(parseScanText('MZMU-EN02O')).toMatchObject({ code: 'MZMU-EN020', exact: false });
    expect(parseScanText('MZMU EN020')).toMatchObject({ code: 'MZMU-EN020', exact: false });
    expect(parseScanText('MZMU-FN020')).toMatchObject({ code: 'MZMU-EN020', exact: false });
    expect(parseScanText('BETB-EN0I5')).toMatchObject({ code: 'BETB-EN015', exact: false });
    expect(parseScanText('ATK/2500 DEF/2000')).toBeNull();
    expect(parseScanText('')).toBeNull();
  });
  const one: ScanCandidate = { name: 'Maiden in Love', printing: { id: ygoPrintingId('MZMU-EN020', 'Super Rare'), label: 'Maze of Muertos', number: 'MZMU-EN020', rarity: 'Super Rare', price: 0.2 } };
  it('fuzzy read with one candidate opens the card instead of adding', () => {
    const plan = planScan(parseScanText('MZMU-EN02O')!, [one], [], new ScanGuard(), 0);
    expect(plan).toMatchObject({ kind: 'open', why: 'fuzzy', name: 'Maiden in Love' });
  });
  it('exact read with one unowned printing auto-adds; several rarities open the card', () => {
    expect(planScan(parseScanText('MZMU-EN020')!, [one], [], new ScanGuard(), 0).kind).toBe('auto-add');
    const two = [one, { ...one, printing: { ...one.printing, id: ygoPrintingId('MZMU-EN020', "Collector's Rare"), rarity: "Collector's Rare" } }];
    expect(planScan(parseScanText('MZMU-EN020')!, two, [], new ScanGuard(), 0)).toMatchObject({ kind: 'open', why: 'several' });
  });
});

describe('Beat fix-first #1: duplicate scans are guarded by printing, with a time window, plus a web-side owned check', () => {
  const sr: ScanCandidate = { name: 'Maiden in Love', printing: { id: 'MZMU-EN020|super rare', label: 'Maze of Muertos', number: 'MZMU-EN020', rarity: 'Super Rare', price: 0.2 } };
  const other: ScanCandidate = { name: 'Maiden in Love', printing: { id: 'MZMI-EN001|secret rare', label: 'Maze of Millennia', number: 'MZMI-EN001', rarity: 'Secret Rare', price: 3 } };
  it('the same printing inside the window is a duplicate; after the window it is not', () => {
    const g = new ScanGuard(10_000);
    const read = parseScanText('MZMU-EN020')!;
    const first = planScan(read, [sr], [], g, 1000);
    expect(first.kind).toBe('auto-add');
    g.mark(first.key, 1000);
    expect(planScan(read, [sr], [], g, 5000).kind).toBe('duplicate');
    expect(planScan(read, [sr], [], g, 11_001).kind).toBe('auto-add');
  });
  it('another printing of the same card name is NOT blocked (the key is the printing, not the name)', () => {
    const g = new ScanGuard(10_000);
    g.mark(ScanGuard.keyOf('MZMU-EN020', [sr]), 1000);
    expect(planScan(parseScanText('MZMI-EN001')!, [other], [], g, 2000).kind).toBe('auto-add');
  });
  it('a printing already owned anywhere is never auto-added again; the card opens instead', () => {
    const cols = [set('MZMU', 'Maze of Muertos', [card('m:0', 'MZMU-EN020', 'Maiden in Love', 'Super Rare', { owned: true, ownedPrinting: 'MZMU-EN020|super rare' })])];
    expect(planScan(parseScanText('MZMU-EN020')!, [sr], cols, new ScanGuard(), 0)).toMatchObject({ kind: 'open', why: 'owned' });
  });
  it('an owned extra copy (another rarity) also counts as owned', () => {
    const row = card('m:0', 'MZMU-EN020', 'Maiden in Love', "Collector's Rare", { owned: true, ownedPrinting: "MZMU-EN020|collector's rare", extraOwned: [{ printing: 'MZMU-EN020|super rare', number: 'MZMU-EN020', rarity: 'Super Rare' }] });
    expect(planScan(parseScanText('MZMU-EN020')!, [sr], [set('MZMU', 'Maze of Muertos', [row])], new ScanGuard(), 0)).toMatchObject({ kind: 'open', why: 'owned' });
  });
  it('auto-add marks the set row (Undo gets the old row back) or adds a new row; undoScan restores it', () => {
    const before = card('m:0', 'MZMU-EN020', 'Maiden in Love', 'Super Rare');
    const data = app([set('MZMU', 'Maze of Muertos', [before]), az([])]);
    const t = scanTarget(data.collections, sr, '2026-12-11T19:00:00.000Z')!;
    expect(t).toMatchObject({ collectionId: 'maze-of-muertos', rowKey: rowKey(before), prev: before });
    let s = reducer(st(data), { type: 'setOwnedPrinting', collectionId: t.collectionId, cardId: before.id, rowKey: t.rowKey!, printingId: sr.printing.id, printing: sr.printing });
    expect(s.data.collections[0].cards[0].owned).toBe(true);
    s = reducer(s, { type: 'undoScan', collectionId: t.collectionId, rowKey: t.rowKey!, prev: t.prev });
    expect(s.data.collections[0].cards[0].owned).toBe(false);
    // No set collection for the code: a new owned row in A-Z, and undo removes it with a tombstone.
    const t2 = scanTarget(data.collections, other, '2026-12-11T19:00:00.000Z')!;
    expect(t2.collectionId).toBe(AZ_ID);
    s = reducer(s, { type: 'addCard', collectionId: AZ_ID, card: t2.newCard! });
    expect(s.data.collections[1].cards).toHaveLength(1);
    s = reducer(s, { type: 'undoScan', collectionId: AZ_ID, rowKey: rowKey(t2.newCard!), prev: null });
    expect(s.data.collections[1].cards).toHaveLength(0);
    expect(s.data.collections[1].removed?.[0].key).toBe(rowKey(t2.newCard!));
  });
  it('local candidates list every rarity of the code from the row and the price snapshot', () => {
    const row = card('m:0', 'MZMU-EN020', 'Maiden in Love', "Collector's Rare");
    const idx = new Map([['MZMU-EN020', [{ number: 'MZMU-EN020', rarity: "Collector's Rare", price: 1 }, { number: 'MZMU-EN020', rarity: 'Super Rare', price: 0.2 }]]]) as never;
    expect(localCandidates('MZMU-EN020', [set('MZMU', 'Maze of Muertos', [row])], idx).map((c) => c.printing.rarity)).toEqual(["Collector's Rare", 'Super Rare']);
  });
});

describe('A-Z rule: separate collections, order, and Beat fix-first #4 (merge keeps every field)', () => {
  const started = () => set('MZMU', 'Maze of Muertos', [
    card('mz:0', 'MZMU-EN001', 'Owned Already', 'Super Rare', { owned: true, ownedPrinting: 'MZMU-EN001|super rare', addedAt: T0, ownedUpdatedAt: T0, paid: 2, condition: 'LP', qty: 2, basis: 4, ownedEdition: '1st' }),
    card('mz:1', 'MZMU-EN002', 'Not Owned Here', 'Rare'),
  ]);
  const azCopy: Partial<Card> = { owned: true, ownedPrinting: 'MZMU-EN001|super rare', addedAt: '2026-11-20T00:00:00.000Z', ownedUpdatedAt: '2026-11-20T00:00:00.000Z', paid: 7.5, condition: 'MP', ownedEdition: 'unl', qty: 3, basis: 22.5, page: 12, slot: 4, slotUpdatedAt: '2026-11-21T00:00:00.000Z' };

  it('unowned A-Z rows of a started set leave A-Z with a tombstone; unstarted sets and other cards stay', () => {
    const data = app([started(), set('LOB', 'Legend of Blue Eyes White Dragon', []), az([
      card('a:0', 'MZMU-EN050', 'Shop For This', 'Rare'),
      card('a:1', 'LOB-001', 'Blue-Eyes White Dragon', 'Ultra Rare'),
      card('a:2', 'RA04-EN018', 'Elsewhere', 'Ultimate Rare'),
    ])]);
    const out = foldAzIntoSets(data, '2026-12-11T00:00:00.000Z');
    const a = out.collections.find((c) => c.id === AZ_ID)!;
    expect(a.cards.map((c) => c.name)).toEqual(['Blue-Eyes White Dragon', 'Elsewhere']);
    expect(a.removed).toEqual([{ key: 'mzmu-en050|shop for this', at: '2026-12-11T00:00:00.000Z' }]);
  });

  it('owned A-Z card into an UNOWNED set row: every owned field and the slot come along', () => {
    const data = app([started(), az([card('a:0', 'MZMU-EN002', 'Not Owned Here', 'Rare', { ...azCopy, ownedPrinting: 'MZMU-EN002|rare' })])]);
    const row = foldAzIntoSets(data).collections[0].cards[1];
    expect(row).toMatchObject({ owned: true, paid: 7.5, condition: 'MP', ownedEdition: 'unl', qty: 3, basis: 22.5, addedAt: '2026-11-20T00:00:00.000Z', page: 12, slot: 4, slotUpdatedAt: '2026-11-21T00:00:00.000Z' });
  });

  it('owned A-Z card into an OWNED set row of the SAME rarity: both copies kept, nothing lost (Beat #4)', () => {
    const data = app([started(), az([card('a:0', 'RA99-EN001', 'Owned Already', 'Super Rare', azCopy)])]);
    const out = foldAzIntoSets(data);
    const row = out.collections[0].cards[0];
    // Main copy unchanged.
    expect(row).toMatchObject({ paid: 2, condition: 'LP', qty: 2, basis: 4, ownedEdition: '1st', addedAt: T0 });
    // A-Z copy kept whole as an extra copy.
    expect(row.extraOwned).toEqual([{
      printing: 'MZMU-EN001|super rare', number: 'MZMU-EN001', rarity: 'Super Rare', from: 'a-z|ra99-en001|owned already',
      edition: 'unl', condition: 'MP', qty: 3, paid: 7.5, basis: 22.5, addedAt: '2026-11-20T00:00:00.000Z', ownedUpdatedAt: '2026-11-20T00:00:00.000Z',
      page: 12, slot: 4, slotUpdatedAt: '2026-11-21T00:00:00.000Z',
    }]);
    expect(out.collections[1].cards).toHaveLength(0);
    // Worth counts 2 + 3 copies of the same printing and both bases.
    const w = collectionWorth(out.collections);
    expect(w.copies).toBe(5);
    expect(w.basis).toBeCloseTo(26.5);
  });

  it('is idempotent, survives backup round-trip and a sync with an older copy that still has the A-Z row', () => {
    const data = app([started(), az([card('a:0', 'RA99-EN001', 'Owned Already', 'Super Rare', azCopy)])]);
    const once = foldAzIntoSets(data, '2026-12-11T00:00:00.000Z');
    expect(foldAzIntoSets(once)).toBe(once);
    const parsed = parseBackup(JSON.parse(JSON.stringify(compactForSync(once))));
    expect(parsed.collections[0].cards[0].extraOwned).toHaveLength(1);
    expect(syncFingerprint(parsed)).toBe(syncFingerprint(compactForSync(once)));
    // Remote is the pre-fold copy (A-Z row still there). Merge + fold must not add the copy twice.
    let s = reducer(st(once), { type: 'applyRemote', data });
    expect(s.data.collections.find((c) => c.id === AZ_ID)!.cards).toHaveLength(0);
    expect(s.data.collections[0].cards[0].extraOwned).toHaveLength(1);
    s = reducer(s, { type: 'applyRemote', data });
    expect(s.data.collections[0].cards[0].extraOwned).toHaveLength(1);
  });

  it('owned A-Z card whose set list is compacted (row not loaded) gets its own row in the set', () => {
    const data = app([started(), az([card('a:0', 'XX', 'Brand New', 'Rare', { ...azCopy, ownedPrinting: 'MZMU-EN077|secret rare' })])]);
    const row = foldAzIntoSets(data).collections[0].cards.find((c) => c.name === 'Brand New')!;
    expect(row).toMatchObject({ number: 'MZMU-EN077', rarity: 'Secret Rare', owned: true, paid: 7.5, condition: 'MP', page: 12, slot: 4 });
  });

  it('A-Z order: owned first by add date (a new card goes last), then unowned by set and name', () => {
    const cards = [
      card('a:0', 'X-1', 'Zeta', 'R', { set: 'Beta Set' }),
      card('a:1', 'X-2', 'Newest', 'R', { owned: true, addedAt: '2026-12-10T00:00:00.000Z' }),
      card('a:2', 'X-3', 'Alpha', 'R', { set: 'Beta Set' }),
      card('a:3', 'X-4', 'Oldest', 'R', { owned: true, addedAt: '2026-11-01T00:00:00.000Z' }),
      card('a:4', 'X-5', 'Mid', 'R', { set: 'Alpha Set' }),
    ];
    const col = az(cards);
    const shown = applyFilters(itemsOf([col]), { q: '', status: 'all', rarity: '', sort: 'sheet', groupBy: 'none' });
    expect(shown.map((x) => x.card.name)).toEqual(['Oldest', 'Newest', 'Mid', 'Alpha', 'Zeta']);
    expect(azOrder(itemsOf([col])).map((x) => x.card.name)).toEqual(['Oldest', 'Newest', 'Mid', 'Alpha', 'Zeta']);
  });

  it('Beat fix-first #3: fold, load and A-Z sort stay fast at real size (2,200 A-Z rows, 160 sets)', () => {
    const sets: Collection[] = [];
    for (let s = 0; s < 160; s++) {
      const code = `S${String(s).padStart(3, '0')}`;
      sets.push(set(code, `Set ${s}`, s < 25 ? [card(`${code}:0`, `${code}-EN001`, `Card ${s}`, 'Rare', { owned: true, addedAt: T0 })] : []));
    }
    const rows: Card[] = [];
    for (let i = 0; i < 2200; i++) {
      const code = `S${String(i % 200).padStart(3, '0')}`;
      rows.push(card(`a:${i}`, `${code}-EN${String(i).padStart(3, '0')}`, `AZ Card ${i}`, 'Rare', i % 50 === 0 ? { owned: true, ownedPrinting: `${code}-EN${String(i).padStart(3, '0')}|rare`, addedAt: T0, page: 1 + (i >> 3), slot: 1 + (i % 9) } : { page: 1 + (i >> 3), slot: 1 + (i % 9) }));
    }
    const data = app([...sets, az(rows)]);
    const t0 = performance.now();
    const s = reducer({ data, loaded: false, notice: null }, { type: 'load', data });
    const a = s.data.collections.find((c) => c.id === AZ_ID)!;
    applyFilters(itemsOf([a]), { q: '', status: 'all', rarity: '', sort: 'sheet', groupBy: 'none' });
    const ms = performance.now() - t0;
    expect(a.cards.length).toBeLessThan(2200);
    expect(ms).toBeLessThan(300);
    // Second load is a no-op for the fold.
    expect(foldAzIntoSets(s.data)).toBe(s.data);
  });
});

describe('extraOwned multi-rarity', () => {
  const row = () => card('m:0', 'MZMU-EN020', 'Maiden in Love', "Collector's Rare", { printings: [
    { id: "MZMU-EN020|collector's rare", label: 'Maze of Muertos', number: 'MZMU-EN020', rarity: "Collector's Rare", price: 1 },
    { id: 'MZMU-EN020|super rare', label: 'Maze of Muertos', number: 'MZMU-EN020', rarity: 'Super Rare', price: 0.2 },
  ] });
  it('first chip marks owned, a second rarity becomes an extra copy, tapping it again takes it off', () => {
    const data = app([set('MZMU', 'Maze of Muertos', [row()])]);
    const [cr, sr] = row().printings!;
    let s = reducer(st(data), { type: 'toggleExtraRarity', collectionId: 'maze-of-muertos', cardId: 'm:0', printing: cr });
    let c = s.data.collections[0].cards[0];
    expect(c).toMatchObject({ owned: true, ownedPrinting: "MZMU-EN020|collector's rare" });
    s = reducer(s, { type: 'toggleExtraRarity', collectionId: 'maze-of-muertos', cardId: 'm:0', printing: sr });
    c = s.data.collections[0].cards[0];
    expect(c.extraOwned).toMatchObject([{ printing: 'MZMU-EN020|super rare', rarity: 'Super Rare', basis: 0.2 }]);
    expect(ownedCopiesOf(c).map((x) => x.ownedPrinting)).toEqual(["MZMU-EN020|collector's rare", 'MZMU-EN020|super rare']);
    expect(collectionWorth(s.data.collections).owned).toBe(2);
    // Main chip is a no-op; the extra chip removes the extra copy.
    expect(reducer(s, { type: 'toggleExtraRarity', collectionId: 'maze-of-muertos', cardId: 'm:0', printing: cr })).toBe(s);
    s = reducer(s, { type: 'toggleExtraRarity', collectionId: 'maze-of-muertos', cardId: 'm:0', printing: sr });
    expect(s.data.collections[0].cards[0].extraOwned).toBeUndefined();
  });
  it('extra copies travel with the tick through a sync merge (newest tick wins)', () => {
    const older = app([set('MZMU', 'Maze of Muertos', [{ ...row(), owned: true, ownedPrinting: "MZMU-EN020|collector's rare", ownedUpdatedAt: '2026-12-01T00:00:00.000Z' }])]);
    const newer = app([set('MZMU', 'Maze of Muertos', [{ ...row(), owned: true, ownedPrinting: "MZMU-EN020|collector's rare", ownedUpdatedAt: '2026-12-02T00:00:00.000Z', extraOwned: [{ printing: 'MZMU-EN020|super rare', number: 'MZMU-EN020', rarity: 'Super Rare' }] }])]);
    expect(mergeAppData(older, newer).collections[0].cards[0].extraOwned).toHaveLength(1);
    expect(mergeAppData(newer, older).collections[0].cards[0].extraOwned).toHaveLength(1);
  });
});

describe('name search and set-number order', () => {
  const cols = [set('MZMU', 'Maze of Muertos', []), set('MZMI', 'Maze of Millennia', []), set('LOB', 'Legend of Blue Eyes White Dragon', [])];
  it('a word from the collection name suggests the collection', () => {
    expect(matchSetsByName('maze', cols).map((h) => h.name)).toEqual(['Maze of Muertos', 'Maze of Millennia']);
    expect(matchSetsByName('muertos', cols).map((h) => h.id)).toEqual(['maze-of-muertos']);
    expect(matchSetsByName('maze mil', cols).map((h) => h.id)).toEqual(['maze-of-millennia']);
    expect(matchSets('MZMU', cols)[0]).toMatchObject({ id: 'maze-of-muertos', via: 'official' });
  });
  it('a set page lists rows in set-number order by default', () => {
    const c = set('MZMU', 'Maze of Muertos', [card('1', 'MZMU-EN010', 'B', 'R'), card('2', 'MZMU-EN002', 'A', 'R'), card('3', 'MZMU-EN100', 'C', 'R')]);
    expect(applyFilters(itemsOf([c]), { q: '', status: 'all', rarity: '', sort: 'sheet', groupBy: 'none' }).map((x) => x.card.number)).toEqual(['MZMU-EN002', 'MZMU-EN010', 'MZMU-EN100']);
  });
});

describe('Beat fix-first #5: no firebaselogging upload', () => {
  it('the manifest removes the datatransport backend discovery service', () => {
    const m = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
    expect(m).toMatch(/com\.google\.android\.datatransport\.runtime\.backends\.TransportBackendDiscovery"\s+tools:node="remove"/);
  });
});

describe('vc25 fix pass, blocker 1: 1.0.5.5 Extended Art / Alternate Art pricing and card names restored', () => {
  const snap = JSON.parse(readFileSync('public/tcgcsv-prices.json', 'utf8')) as { fetchedAt: string; groups: Record<string, { printings: [number, { number: string; rarity: string; price: number | null }][] }> };
  const rows = Object.values(snap.groups).flatMap((g) => g.printings.map(([, r]) => r));
  it('the price snapshot has the art-variant rows (41 Extended Art, 84 Alternate Art, counting the source note)', () => {
    expect(rows.filter((r) => r.rarity.includes('Extended Art'))).toHaveLength(40);
    expect(rows.filter((r) => r.rarity.includes('Alternate Art'))).toHaveLength(84);
    expect(snap.fetchedAt).toBe('2026-12-09T17:17:33.528Z');
  });
  it('card-names.json has the 14,714 names from 1.0.5.6', () => {
    const names = (JSON.parse(readFileSync('public/card-names.json', 'utf8')) as { names: string[] }).names;
    expect(names).toHaveLength(14714);
    for (const n of ['Counterattack Hand', 'Lightning Blast', 'The Three Skyblaster Musketeers of Summoning God']) expect(names).toContain(n);
  });
  it("Devin's MAMS-EN007 Extended Art row prices at $34.25, not the plain Ultra Rare $0.78", async () => {
    const { parseBackup } = await import('../src/lib/backup');
    const { applySetGroupPrintings } = await import('../src/lib/hydrate-printings');
    const { buildPriceIndex } = await import('../src/lib/tcgcsv');
    const { priceFor, rarityFor } = await import('../src/lib/printings');
    const idx = buildPriceIndex(snap as never);
    const col: Collection = { id: 'magnificent-maestros', name: 'Magnificent Maestros', kind: 'set', source: 'sheet', setCode: 'MAMS', cards: [
      card('mm:6', 'MAMS-EN007', 'Crimson Dragon Quetzalcoatl (extended art)', 'Ultra Rare', { owned: true, ownedPrinting: 'MAMS-EN007|ultra rare (extended art)', ownedEdition: 'unl', price: 41.04 }),
    ] };
    const [row] = applySetGroupPrintings(col.cards, idx, col.name, { sameCodeRarities: true });
    expect(priceFor(row, col)).toBe(34.25);
    expect(rarityFor(row, col)).toBe('Ultra Rare (Extended Art)');
    void parseBackup;
  });
  it('the refresh script keeps art-variant products as their own rarity row only when a plain product exists', async () => {
    const scriptPath = '../scripts/refresh-reprint-prices.mjs';
    const mod = await import(/* @vite-ignore */ scriptPath) as { mapGroup: (p: unknown[], pr: unknown[], spec?: unknown) => [number, { number: string; rarity: string; price: number | null }][]; artVariantOf: (n: string) => string };
    const prod = (productId: number, name: string, number: string, rarity: string) => ({ productId, name, extendedData: [{ name: 'Number', value: number }, { name: 'Rarity', value: rarity }] });
    const price = (productId: number, marketPrice: number) => ({ productId, marketPrice, subTypeName: '1st Edition' });
    const out = mod.mapGroup([
      prod(1, 'Crimson Dragon Quetzalcoatl', 'MAMS-EN007', 'Ultra Rare'),
      prod(2, 'Crimson Dragon Quetzalcoatl (Extended Art)', 'MAMS-EN007', 'Ultra Rare'),
      prod(3, 'Blue-Eyes Toon Dragon (Extended Art)', 'MAMS-EN120', 'Ultra Rare'),
      prod(4, 'Dark Magician Girl the Dragon Knight (Alternate Art) (Blue)', 'DLCS-EN006', 'Ultra Rare'),
      prod(5, 'Dark Magician Girl the Dragon Knight', 'DLCS-EN006', 'Ultra Rare'),
    ], [price(1, 0.87), price(2, 34.25), price(3, 17.29), price(4, 7.08), price(5, 7.59)]).map(([, r]) => [r.number, r.rarity, r.price]);
    expect(out).toContainEqual(['MAMS-EN007', 'Ultra Rare', 0.87]);
    expect(out).toContainEqual(['MAMS-EN007', 'Ultra Rare (Extended Art)', 34.25]);
    expect(out).toContainEqual(['MAMS-EN120', 'Ultra Rare', 17.29]);
    expect(out).toContainEqual(['DLCS-EN006', 'Ultra Rare (Alternate Art)', 7.08]);
  });
});

describe('vc25 fix pass, blocker 2 + nits: scan session back to the scanner', () => {
  it('a pick is detected when a row of the scanned card becomes owned or its tick changes', async () => {
    const { ownedSignature, pickedSince } = await import('../src/lib/scan-session');
    const before = ownedSignature([{ id: 'm', cards: [{ name: 'Four Dragons', number: 'MAMS-EN013', owned: false }] }], 'Four Dragons');
    expect(pickedSince(before, ownedSignature([{ id: 'm', cards: [{ name: 'Four Dragons', number: 'MAMS-EN013', owned: false }] }], 'Four Dragons'))).toBe(false);
    expect(pickedSince(before, ownedSignature([{ id: 'm', cards: [{ name: 'Four Dragons', number: 'MAMS-EN013', owned: true, ownedUpdatedAt: 'x', ownedPrinting: 'MAMS-EN013|ultra rare' }] }], 'Four Dragons'))).toBe(true);
    // Another card's tick doesn't count.
    expect(pickedSince(before, ownedSignature([{ id: 'm', cards: [{ name: 'Other', number: 'MAMS-EN014', owned: true, ownedUpdatedAt: 'x' }] }], 'Four Dragons'))).toBe(false);
  });
  it('ScanFlow starts a session when a scan opens a card, returns after a pick unless Stay is on, and offers Back to scanner', () => {
    const src = readFileSync('src/components/ScanFlow.tsx', 'utf8');
    expect(src).toMatch(/startScanSession\(code, name/);
    expect(src).toMatch(/if \(stayOnCard\(\)\) \{\s*endScanSession\(\);/);
    expect(src).toContain('Back to scanner');
  });
  it('nit 1: every path that opens a card or notes a duplicate clears the previous add (stale Undo)', () => {
    const src = readFileSync('src/components/ScanFlow.tsx', 'utf8');
    const open = src.slice(src.indexOf('const openCardForScan'), src.indexOf('const handle'));
    expect(open).toContain('setAdded(null)');
    const dup = src.slice(src.indexOf("plan.kind === 'duplicate'"), src.indexOf('guard.mark(plan.key'));
    expect(dup).toContain('setAdded(null)');
    // nit 2: a duplicate goes back to the camera by itself.
    expect(dup).toContain('openCamera()');
  });
  it('nit 2: the native duplicate compare also normalizes B/8 and S/5', () => {
    const kt = readFileSync('android/app/src/main/java/com/cardvault/app/ScannerActivity.kt', 'utf8');
    expect(kt).toContain(".replace('B', '8').replace('S', '5')");
  });
  it('nit 3: the page gets bottom padding while the scan bar is open', () => {
    expect(readFileSync('src/styles.css', 'utf8')).toMatch(/body\.scan-bar-open main \{ padding-bottom: \d+px; \}/);
  });
});

describe('vc25 fix pass, nit 5: A-Z slot kept when the unowned set row already has a slot', () => {
  it('the A-Z page/slot replaces the unowned set row slot', () => {
    const setCol = set('MZMU', 'Maze of Muertos', [
      card('mz:0', 'MZMU-EN001', 'Owned Already', 'Super Rare', { owned: true, addedAt: T0 }),
      card('mz:1', 'MZMU-EN002', 'Not Owned Here', 'Rare', { page: 2, slot: 5 }),
    ]);
    const data = app([setCol, az([card('a:0', 'MZMU-EN002', 'Not Owned Here', 'Rare', { owned: true, ownedPrinting: 'MZMU-EN002|rare', addedAt: T0, page: 7, slot: 3 })])]);
    const row = foldAzIntoSets(data).collections[0].cards[1];
    expect(row).toMatchObject({ owned: true, page: 7, slot: 3 });
  });
  it('with no A-Z slot the set row keeps its own', () => {
    const setCol = set('MZMU', 'Maze of Muertos', [
      card('mz:0', 'MZMU-EN001', 'Owned Already', 'Super Rare', { owned: true, addedAt: T0 }),
      card('mz:1', 'MZMU-EN002', 'Not Owned Here', 'Rare', { page: 2, slot: 5 }),
    ]);
    const data = app([setCol, az([card('a:0', 'MZMU-EN002', 'Not Owned Here', 'Rare', { owned: true, ownedPrinting: 'MZMU-EN002|rare', addedAt: T0 })])]);
    expect(foldAzIntoSets(data).collections[0].cards[1]).toMatchObject({ owned: true, page: 2, slot: 5 });
  });
});
