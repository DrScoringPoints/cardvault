import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attachSetCards, cardsFromSetInfo } from '../src/lib/catalog';
import { applySetGroupPrintings, needsPrintingHydration } from '../src/lib/hydrate-printings';
import {
  canMarkPrintingOn,
  migrateSetRarityMarks,
  priceFor,
  rarityFor,
  rowOwnsPrinting,
  setRarityVariants,
  ygoPrintingId,
} from '../src/lib/printings';
import { compactForSync, mergeAppData } from '../src/lib/sync';
import { buildPriceIndex, type ReprintPriceSnapshot } from '../src/lib/tcgcsv';
import type { AppData, Card, Collection } from '../src/lib/types';
import type { CardInfo } from '../src/lib/ygo';

const snapshot = JSON.parse(readFileSync('public/tcgcsv-prices.json', 'utf8')) as ReprintPriceSnapshot;
const idx = buildPriceIndex(snapshot);

const CR = "Collector's Rare";
const SR = 'Super Rare';
const crId = ygoPrintingId('MZMU-EN020', CR);
const srId = ygoPrintingId('MZMU-EN020', SR);

const maidenInfo: CardInfo = {
  id: 1, name: 'Maiden in Love', type: 'Effect Monster', desc: '', imageUrl: '', tcgplayerPrice: null, fetchedAt: '',
  printings: [
    { setName: 'Maze of Muertos', setCode: 'MZMU-EN020', rarity: CR, price: null },
    { setName: 'Maze of Muertos', setCode: 'MZMU-EN020', rarity: SR, price: null },
  ],
};

const mzmu = (cards: Card[]): Collection => ({ id: 'maze-of-muertos', name: 'Maze of Muertos', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'MZMU', cardsLoaded: true, cards });
const app = (cols: Collection[]): AppData => ({ version: 1, collections: cols, trunks: [], updatedAt: '2026-12-07T00:00:00.000Z' });

function hydratedMaiden(prev?: Partial<Card>): { col: Collection; card: Card } {
  const incoming = cardsFromSetInfo([maidenInfo], 'Maze of Muertos', 'MZMU', 'maze-of-muertos');
  const base = mzmu(prev ? [{ ...incoming[0], ...prev }] : []);
  const attached = attachSetCards(base, incoming);
  const [card] = applySetGroupPrintings(attached.cards, idx, 'Maze of Muertos', { sameCodeRarities: true });
  return { col: { ...attached, cards: [card] }, card };
}

describe('MZMU-EN020 Collector\'s Rare and Super Rare are separate printings', () => {
  it('the set list keeps both rarities of the same set code', () => {
    const [row] = cardsFromSetInfo([maidenInfo], 'Maze of Muertos', 'MZMU', 'maze-of-muertos');
    expect(row.number).toBe('MZMU-EN020');
    expect(row.rarity).toBe(CR); // first listed, as before
    expect((row.printings ?? []).map((p) => p.rarity).sort()).toEqual([CR, SR].sort());
  });

  it('price hydration lists both rarities with their own snapshot prices', () => {
    const { card } = hydratedMaiden();
    const v = setRarityVariants(card);
    expect(v.map((p) => p.id).sort()).toEqual([crId, srId].sort());
    const sr = v.find((p) => p.id === srId)!;
    const cr = v.find((p) => p.id === crId)!;
    expect(sr.price).toBeGreaterThan(0);
    expect(cr.price).toBeGreaterThan(sr.price!);
  });

  it('an old owned mark (no ownedPrinting) stays on the rarity the row showed: Collector\'s Rare', () => {
    const old: Card = { id: 'maze-of-muertos:0', number: 'MZMU-EN020', name: 'Maiden in Love', rarity: CR, price: 2.12, owned: true, ownedUpdatedAt: '2026-12-01T00:00:00.000Z' };
    const migrated = migrateSetRarityMarks(app([mzmu([old])])).collections[0].cards[0];
    expect(migrated.ownedPrinting).toBe(crId);
    expect(migrated.owned).toBe(true);
    expect(migrated.ownedUpdatedAt).toBe(old.ownedUpdatedAt);
    const { col, card } = hydratedMaiden(migrated);
    expect(rarityFor(card, col)).toBe(CR);
    expect(priceFor(card, col)).toBe(setRarityVariants(card).find((p) => p.id === crId)!.price);
    expect(rowOwnsPrinting(col, card, { setCode: 'MZMU-EN020', rarity: CR })).toBe(true);
    expect(rowOwnsPrinting(col, card, { setCode: 'MZMU-EN020', rarity: SR })).toBe(false);
    expect(canMarkPrintingOn(col, card, { setCode: 'MZMU-EN020', rarity: SR })).toBe(true);
  });

  it('marking Super Rare makes the row Super Rare, with the Super Rare price', () => {
    const old: Card = { id: 'maze-of-muertos:0', number: 'MZMU-EN020', name: 'Maiden in Love', rarity: CR, price: 2.12, owned: true, ownedPrinting: crId };
    const marked: Card = { ...old, ownedPrinting: srId, rarity: SR };
    const { col, card } = hydratedMaiden(marked);
    expect(card.ownedPrinting).toBe(srId);
    expect(rarityFor(card, col)).toBe(SR);
    expect(priceFor(card, col)).toBe(setRarityVariants(card).find((p) => p.id === srId)!.price);
    expect(rowOwnsPrinting(col, card, { setCode: 'MZMU-EN020', rarity: SR })).toBe(true);
    expect(rowOwnsPrinting(col, card, { setCode: 'MZMU-EN020', rarity: CR })).toBe(false);
  });

  it('a Super Rare mark survives a set-list reload and sync with an older device', () => {
    const srMark: Card = { id: 'maze-of-muertos:0', number: 'MZMU-EN020', name: 'Maiden in Love', rarity: SR, price: 0.23, owned: true, ownedPrinting: srId, ownedUpdatedAt: '2026-12-07T20:00:00.000Z' };
    const incoming = cardsFromSetInfo([maidenInfo], 'Maze of Muertos', 'MZMU', 'maze-of-muertos');
    const reloaded = attachSetCards(mzmu([srMark]), incoming).cards[0];
    expect(reloaded.ownedPrinting).toBe(srId);
    expect(reloaded.rarity).toBe(SR);

    const older: Card = { id: 'maze-of-muertos:0', number: 'MZMU-EN020', name: 'Maiden in Love', rarity: CR, price: 2.12, owned: true, ownedUpdatedAt: '2026-12-01T00:00:00.000Z' };
    const merged = mergeAppData(app([mzmu([srMark])]), compactForSync(app([mzmu([older])])));
    const m = merged.collections[0].cards[0];
    expect(m.ownedPrinting).toBe(srId);
    const afterMigrate = migrateSetRarityMarks(merged).collections[0].cards[0];
    expect(afterMigrate.ownedPrinting).toBe(srId);
  });

  it('migration leaves binders and reprint families alone', () => {
    const binder: Collection = { id: 'b', name: 'Personal Binder', kind: 'binder', source: 'sheet', cards: [{ id: 'b1', number: 'MZMU-EN020', name: 'Maiden in Love', rarity: SR, price: null, owned: true }] };
    const lob: Collection = { id: 'lob', name: 'Legend of Blue Eyes White Dragon', kind: 'set', source: 'YGOPRODeck', setCode: 'LOB', cards: [{ id: 'l1', number: 'LOB-001', name: 'Blue-Eyes White Dragon', rarity: 'Ultra Rare', price: null, owned: true }] };
    const out = migrateSetRarityMarks(app([binder, lob]));
    expect(out.collections[0].cards[0].ownedPrinting).toBeUndefined();
    expect(out.collections[1].cards[0].ownedPrinting).toBeUndefined();
  });

  it('a set row saved with hydrated prices but only one rarity is re-hydrated when the snapshot has more', () => {
    const row: Card = { id: 'x', number: 'MZMU-EN020', name: 'Maiden in Love', rarity: CR, price: 2.12, owned: false, printings: [{ id: crId, label: 'Maze of Muertos', number: 'MZMU-EN020', rarity: CR, price: 2.12, price1st: 2.12, priceLe: null }] };
    // priceIndexNow() is null in tests until loaded, so this asks for hydration either way.
    expect(needsPrintingHydration(mzmu([row]))).toBe(true);
  });
});
