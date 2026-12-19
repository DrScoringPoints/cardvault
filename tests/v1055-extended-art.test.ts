import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs module shared with the snapshot script
import { artVariantOf, mapGroup } from '../scripts/tcgcsv-map.mjs';
import { attachSetCards, cardsFromSetInfo } from '../src/lib/catalog';
import { applySetGroupPrintings } from '../src/lib/hydrate-printings';
import { canMarkPrintingOn, priceFor, rarityFor, rowOwnsPrinting, setRarityVariants, ygoPrintingId } from '../src/lib/printings';
import { buildPriceIndex, snapshotPrice, type ReprintPriceSnapshot } from '../src/lib/tcgcsv';
import type { Card, Collection } from '../src/lib/types';
import { applySnapshotPrices, parsePrinting, type CardInfo } from '../src/lib/ygo';

const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const snapshot = json('public/tcgcsv-prices.json') as ReprintPriceSnapshot;
const idx = buildPriceIndex(snapshot);

const UR = 'Ultra Rare';
const EA = 'Ultra Rare (Extended Art)';
const urId = ygoPrintingId('MAMS-EN007', UR);
const eaId = ygoPrintingId('MAMS-EN007', EA);

// Real YGOPRODeck record (Dec 9, 2026): MAMS-EN007 is listed once per rarity, with no extended art entry.
const rec = json('tests/fixtures/ygoprodeck-crimson-dragon-quetzalcoatl.json').data[0];
const info: CardInfo = {
  id: rec.id, name: rec.name, type: rec.humanReadableCardType, desc: '', imageUrl: '', tcgplayerPrice: 0.83, fetchedAt: '',
  printings: rec.card_sets.map(parsePrinting),
};

const mams = (cards: Card[]): Collection => ({ id: 'magnificent-maestros', name: 'Magnificent Maestros', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'MAMS', cardsLoaded: true, cards });

function hydrated(prev?: Partial<Card>): { col: Collection; card: Card } {
  const incoming = cardsFromSetInfo([info], 'Magnificent Maestros', 'MAMS', 'magnificent-maestros');
  const base = mams(prev ? [{ ...incoming[0], ...prev }] : []);
  const attached = attachSetCards(base, incoming);
  const [card] = applySetGroupPrintings(attached.cards, idx, 'Magnificent Maestros', { sameCodeRarities: true });
  return { col: { ...attached, cards: [card] }, card };
}

describe('snapshot builder keeps Extended Art as its own row', () => {
  const products = json('tests/fixtures/tcgcsv-mams-en007-products.json');
  const prices = json('tests/fixtures/tcgcsv-mams-en007-prices.json');

  it('reads the art tag from the product name', () => {
    expect(artVariantOf('Crimson Dragon Quetzalcoatl (Extended Art)')).toBe('Extended Art');
    expect(artVariantOf('Ame no Murakumo no Mitsurugi (Emblazoned Alternate Art)')).toBe('Emblazoned Alternate Art');
    expect(artVariantOf('El Shaddoll Winda (Alternate Art) (Quarter Century Secret Rare)')).toBe('Alternate Art');
    expect(artVariantOf('Crimson Dragon Quetzalcoatl (Starlight Rare)')).toBe('');
    expect(artVariantOf('Crimson Dragon Quetzalcoatl')).toBe('');
  });

  it('MAMS-EN007: regular Ultra Rare and Extended Art are separate rows with separate prices (TCGplayer productIds 731493 / 731494)', () => {
    const rows = mapGroup(products, prices, undefined).map(([, r]: [number, { rarity: string; price: number }]) => r);
    const by = Object.fromEntries(rows.map((r: { rarity: string; price: number }) => [r.rarity, r.price]));
    expect(Object.keys(by).sort()).toEqual(['Grand Master Rare', EA, 'Starlight Rare', UR].sort());
    expect(by[UR]).toBe(0.78);
    expect(by[EA]).toBe(34.25);
    expect(by['Starlight Rare']).toBe(246.5);
  });

  it('an art-only product with no regular twin keeps its plain rarity (nothing is renamed that does not collide)', () => {
    const only = products.filter((p: { productId: number }) => p.productId === 731494);
    const rows = mapGroup(only, prices, undefined).map(([, r]: [number, { rarity: string }]) => r.rarity);
    expect(rows).toEqual([UR]);
  });
});

describe('Crimson Dragon Quetzalcoatl extended art copy', () => {
  it('the shipped snapshot has both Ultra Rare rows, from TCGplayer', () => {
    const rows = idx.get('MAMS-EN007') ?? [];
    const ur = rows.find((r) => r.rarity === UR)!;
    const ea = rows.find((r) => r.rarity === EA)!;
    expect(ea.price).toBeGreaterThan(30);
    expect(ea.price).toBeLessThan(40);
    expect(ur.price).toBeLessThan(2);
    expect(snapshotPrice(idx, 'MAMS-EN007', UR)?.price).toBe(ur.price);
    expect(snapshotPrice(idx, 'MAMS-EN007', EA)?.price).toBe(ea.price);
  });

  it('set page row offers Extended Art next to the other rarities, each with its own price', () => {
    const { card } = hydrated();
    const v = setRarityVariants(card);
    const ids = v.map((p) => p.id);
    expect(ids).toContain(urId);
    expect(ids).toContain(eaId);
    expect(v.find((p) => p.id === eaId)!.price).toBe(snapshotPrice(idx, 'MAMS-EN007', EA)!.price);
    expect(v.find((p) => p.id === urId)!.price).toBe(snapshotPrice(idx, 'MAMS-EN007', UR)!.price);
  });

  it('marked as Extended Art, the row shows the extended art price (about $34), not the regular $0.8', () => {
    const marked: Partial<Card> = { owned: true, ownedPrinting: eaId, rarity: EA, ownedUpdatedAt: '2026-12-09T17:00:00.000Z' };
    const { col, card } = hydrated(marked);
    expect(rarityFor(card, col)).toBe(EA);
    const price = priceFor(card, col)!;
    expect(price).toBe(snapshotPrice(idx, 'MAMS-EN007', EA)!.price);
    expect(price).toBeGreaterThan(30);
    expect(rowOwnsPrinting(col, card, { setCode: 'MAMS-EN007', rarity: EA })).toBe(true);
    expect(rowOwnsPrinting(col, card, { setCode: 'MAMS-EN007', rarity: UR })).toBe(false);
  });

  it('the regular Ultra Rare copy is unchanged', () => {
    const { col, card } = hydrated({ owned: true, ownedPrinting: urId, rarity: UR });
    expect(rarityFor(card, col)).toBe(UR);
    expect(priceFor(card, col)).toBe(snapshotPrice(idx, 'MAMS-EN007', UR)!.price);
    expect(priceFor(card, col)!).toBeLessThan(2);
  });

  it('card page: the Extended Art printing is listed, priced, and can be marked on the set row', () => {
    const priced = applySnapshotPrices(info, idx);
    const ea = priced.printings.find((p) => p.setCode === 'MAMS-EN007' && p.rarity === EA)!;
    expect(ea.price).toBe(snapshotPrice(idx, 'MAMS-EN007', EA)!.price);
    const ur = priced.printings.find((p) => p.setCode === 'MAMS-EN007' && p.rarity === UR)!;
    expect(ur.price).toBe(snapshotPrice(idx, 'MAMS-EN007', UR)!.price);
    const { col, card } = hydrated();
    expect(canMarkPrintingOn(col, card, { setCode: 'MAMS-EN007', rarity: EA })).toBe(true);
  });

  it('other Extended Art cards are split the same way (MAMS-EN001 Blue-Eyes, MAMO-EN001 Dark Magician)', () => {
    for (const num of ['MAMS-EN001', 'MAMO-EN001']) {
      const rows = idx.get(num) ?? [];
      const ea = rows.find((r) => /extended art/i.test(r.rarity));
      const ur = rows.find((r) => r.rarity === UR);
      expect(ea, num).toBeDefined();
      expect(ur, num).toBeDefined();
      expect(ea!.price).not.toBe(ur!.price);
    }
  });
});
