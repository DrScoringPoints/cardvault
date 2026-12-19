import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalPrintingId, canonicalRarity, samePrintingId } from '../src/lib/rarity';
import { buildPriceIndex, snapshotPrice, type ReprintPriceSnapshot } from '../src/lib/tcgcsv';
import { applySnapshotPrices, parsePrinting, type CardInfo } from '../src/lib/ygo';
import { cardPrintingsFromYgo } from '../src/lib/hydrate-printings';
import { defaultPrintingId, hitOwnsPrinting, ygoPrintingId } from '../src/lib/printings';
import { matchPrintings, sortHitsBySetCode } from '../src/lib/printing-search';
import type { Card, Collection } from '../src/lib/types';

const snapshot = JSON.parse(readFileSync('public/tcgcsv-prices.json', 'utf8')) as ReprintPriceSnapshot;
const idx = buildPriceIndex(snapshot);

const RA04 = ["Collector's Rare", 'Platinum Secret Rare', 'Quarter Century Secret Rare', 'Secret Rare', 'Super Rare', 'Ultimate Rare', 'Ultra Rare'];
const ehther = (): CardInfo => ({
  id: 1, name: 'Ehther the Heavenly Monarch', type: 'Monster', desc: '', imageUrl: '', tcgplayerPrice: null, fetchedAt: 'x',
  printings: [
    parsePrinting({ set_name: 'Emperor of Darkness Structure Deck', set_code: 'SR01-EN000', set_rarity: 'Ultra Rare' }),
    ...RA04.map((r) => parsePrinting({ set_name: 'Quarter Century Stampede', set_code: 'RA04-EN018', set_rarity: r })),
  ],
});

describe('rarity names match between card data and prices', () => {
  it('Rarity Collection (RA01 to RA05) uses the Prismatic names; other sets keep plain Collector\'s and Ultimate', () => {
    for (const code of ['RA01-EN018', 'RA02-EN018', 'RA03-EN018', 'RA04-EN018', 'RA05-EN073']) {
      expect(canonicalRarity(code, "Collector's Rare")).toBe("Prismatic Collector's Rare");
      expect(canonicalRarity(code, 'Ultimate Rare')).toBe('Prismatic Ultimate Rare');
      expect(canonicalRarity(code, "Prismatic Collector's Rare")).toBe("Prismatic Collector's Rare");
      expect(canonicalRarity(code, 'Ultra Rare')).toBe('Ultra Rare');
      expect(canonicalRarity(code, 'Starlight Rare')).toBe('Starlight Rare');
    }
    expect(canonicalRarity('LOB-EN001', 'Ultimate Rare')).toBe('Ultimate Rare');
    expect(canonicalRarity('LCYW-EN001', "Collector's Rare")).toBe("Collector's Rare");
    expect(canonicalRarity('RA06-EN001', 'Ultimate Rare')).toBe('Ultimate Rare');
    expect(canonicalRarity('SR01-EN000', 'Ghost Rare')).toBe('Ghost Rare');
  });

  it('fixes other spelling differences', () => {
    expect(canonicalRarity('SP18-EN036', 'Starfoil')).toBe('Starfoil Rare');
    expect(canonicalRarity('MAMA-EN112', "Ultra Rare (Pharaoh's Rare)")).toBe("Ultra Pharaoh's Rare");
    expect(canonicalRarity('X-EN001', 'PLatinum Secret Rare')).toBe('Platinum Secret Rare');
    expect(canonicalRarity('X-EN001', '')).toBe('');
  });

  it('Ehther RA04-EN018: all seven rarities show their snapshot price (none is a dash)', () => {
    const info = applySnapshotPrices(ehther(), idx);
    const ra = info.printings.filter((p) => p.setCode === 'RA04-EN018');
    expect(ra.map((p) => p.rarity).sort()).toEqual(
      ["Platinum Secret Rare", "Prismatic Collector's Rare", 'Prismatic Ultimate Rare', 'Quarter Century Secret Rare', 'Secret Rare', 'Super Rare', 'Ultra Rare'].sort());
    for (const p of ra) expect(p.price, p.rarity).toBeGreaterThan(0);
    expect(ra.find((p) => p.rarity === "Prismatic Collector's Rare")!.price).toBe(snapshotPrice(idx, 'RA04-EN018', "Prismatic Collector's Rare")!.price);
    expect(ra.find((p) => p.rarity === 'Prismatic Ultimate Rare')!.price).toBe(snapshotPrice(idx, 'RA04-EN018', 'Prismatic Ultimate Rare')!.price);
  });

  it('the price lookup itself accepts the card-data names (stale cached data included)', () => {
    expect(snapshotPrice(idx, 'RA01-EN018', "Collector's Rare")?.price).toBeGreaterThan(0);
    expect(snapshotPrice(idx, 'RA01-EN018', 'Ultimate Rare')?.price).toBeGreaterThan(0);
    expect(snapshotPrice(idx, 'RA01-EN018', 'Ultra Rare')?.price).toBeGreaterThan(0);
    // never another rarity's price when several rows exist and nothing matches
    expect(snapshotPrice(idx, 'RA01-EN018', 'Ghost Rare')).toBeUndefined();
  });

  it('old sets keep plain Ultimate Rare and price it', () => {
    const lob = [...idx.entries()].find(([k, rows]) => k.startsWith('CRV-') && rows.some((r) => r.rarity === 'Ultimate Rare'));
    expect(lob).toBeTruthy();
    expect(snapshotPrice(idx, lob![0], 'Ultimate Rare')?.rarity).toBe('Ultimate Rare');
    const amde = [...idx.entries()].find(([k, rows]) => k.startsWith('AMDE-') && rows.some((r) => r.rarity === "Collector's Rare"))!;
    expect(snapshotPrice(idx, amde[0], "Collector's Rare")?.rarity).toBe("Collector's Rare");
  });

  it('Short Print and Super Short Print take the Common row', () => {
    const rows = [...idx.entries()].find(([k, r]) => k.startsWith('IOC-EN016') && r.length)!;
    expect(snapshotPrice(idx, rows[0], 'Short Print')?.rarity).toBe('Common');
    expect(snapshotPrice(idx, rows[0], 'Super Short Print')?.rarity).toBe('Common');
  });

  it('printing ids are stable across the rename, so an owned printing saved before still resolves', () => {
    expect(ygoPrintingId('RA04-EN018', "Collector's Rare")).toBe("RA04-EN018|prismatic collector's rare");
    expect(canonicalPrintingId("ra04-en018|collector's rare")).toBe("RA04-EN018|prismatic collector's rare");
    expect(samePrintingId("RA04-EN018|ultimate rare", 'RA04-EN018|prismatic ultimate rare')).toBe(true);
    expect(samePrintingId('LOB-EN001|ultimate rare', 'LOB-EN001|ultimate rare')).toBe(true);
    expect(samePrintingId('RA04-EN018|ultra rare', 'RA04-EN018|super rare')).toBe(false);

    const printings = cardPrintingsFromYgo(ehther());
    const owned: Card = { id: 'e', number: 'RA04-EN018', name: 'Ehther the Heavenly Monarch', rarity: "Collector's Rare", price: null, owned: true, ownedPrinting: "RA04-EN018|collector's rare", printings };
    const id = defaultPrintingId(owned)!;
    expect(id).toBe("RA04-EN018|prismatic collector's rare");
    const col: Collection = { id: 'b', name: 'Personal Binder', kind: 'binder', source: 's', cards: [owned] };
    expect(hitOwnsPrinting(owned, col, { setCode: 'RA04-EN018', rarity: "Prismatic Collector's Rare" })).toBe(true);
    expect(hitOwnsPrinting(owned, col, { setCode: 'RA04-EN018', rarity: 'Ultra Rare' })).toBe(false);
  });
});

describe('printing picker list', () => {
  it('shows canonical rarities and sorts by set code, RA01 before RA04, numbers in order', () => {
    const cards = [{
      name: 'Ehther the Heavenly Monarch',
      printings: [
        { setName: 'Quarter Century Stampede', setCode: 'RA04-EN018', rarity: "Collector's Rare", price: null },
        { setName: 'Emperor of Darkness Structure Deck', setCode: 'SR01-EN000', rarity: 'Ultra Rare', price: 1 },
        { setName: 'Quarter Century Bonanza', setCode: 'RA01-EN018', rarity: 'Ultimate Rare', price: null },
        { setName: 'Quarter Century Bonanza', setCode: 'RA01-EN018', rarity: "Prismatic Ultimate Rare", price: 0.32 },
        { setName: 'Quarter Century Stampede', setCode: 'RA04-EN100', rarity: 'Ultra Rare', price: null },
        { setName: 'Quarter Century Stampede', setCode: 'RA04-EN018', rarity: 'Ultra Rare', price: 0.17 },
      ],
    }];
    const hits = matchPrintings(cards, 'ehther', 60);
    // the stale "Ultimate Rare" and the Prismatic spelling are one printing, not two rows
    expect(hits.filter((h) => h.setCode === 'RA01-EN018').length).toBe(1);
    const sorted = sortHitsBySetCode(hits);
    expect(sorted.map((h) => `${h.setCode} ${h.rarity}`)).toEqual([
      'RA01-EN018 Prismatic Ultimate Rare',
      "RA04-EN018 Prismatic Collector's Rare",
      'RA04-EN018 Ultra Rare',
      'RA04-EN100 Ultra Rare',
      'SR01-EN000 Ultra Rare',
    ]);
  });
});
