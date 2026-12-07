import { describe, expect, it } from 'vitest';
import { parseBackup } from '../src/lib/backup';
import {
  defaultOwnedEdition,
  editionShortLabel,
  isFirstEditionSubtype,
  isLimitedEditionPrinting,
  isLimitedEditionProduct,
  isLimitedSubtype,
  migrateLimitedEditionMarks,
} from '../src/lib/limited-edition';
import { ownedEditionOf, priceFor } from '../src/lib/printings';
import { pickFirstEditionMarket, pickLimitedEditionMarket, pickUnlimitedMarket } from '../src/lib/tcgcsv';
import type { AppData, Card, Collection } from '../src/lib/types';
import { wishLow } from '../src/lib/wishlist';

const leRows = [
  { productId: 1, marketPrice: 12.69, subTypeName: 'Limited' },
  { productId: 1, marketPrice: 80, subTypeName: 'Normal' },
];
const firstRows = [
  { productId: 2, marketPrice: 1.2, subTypeName: 'Unlimited' },
  { productId: 2, marketPrice: 4.5, subTypeName: '1st Edition' },
];
const megaPackRows = [
  { productId: 3, marketPrice: 0.4, subTypeName: '1st Edition' },
];

describe('tcgcsv Limited vs 1st Edition subtypes', () => {
  it('does not treat Unlimited as Limited', () => {
    expect(isLimitedSubtype('Limited')).toBe(true);
    expect(isLimitedSubtype('Limited Edition')).toBe(true);
    expect(isLimitedSubtype('Unlimited')).toBe(false);
    expect(isLimitedSubtype('1st Edition')).toBe(false);
    expect(isFirstEditionSubtype('1st Edition')).toBe(true);
    expect(isFirstEditionSubtype('Limited')).toBe(false);
  });

  it('stores the Limited market as priceLe and does not use Normal or Limited as Unlimited', () => {
    expect(pickLimitedEditionMarket(leRows)).toBe(12.69);
    expect(pickUnlimitedMarket(leRows)).toBeNull();
    expect(pickFirstEditionMarket(leRows)).toBeNull();
    expect(pickUnlimitedMarket(firstRows)).toBe(1.2);
    expect(pickFirstEditionMarket(firstRows)).toBe(4.5);
    expect(pickLimitedEditionMarket(firstRows)).toBeNull();
    expect(pickFirstEditionMarket(megaPackRows)).toBe(0.4);
    expect(pickLimitedEditionMarket(megaPackRows)).toBeNull();
  });
});

describe('Limited Edition product and printing detection', () => {
  it('treats tin promo products as Limited Edition, but not Mega Packs', () => {
    expect(isLimitedEditionProduct('2019 Gold Sarcophagus Tin', 'CT16')).toBe(true);
    expect(isLimitedEditionProduct('25th Anniversary Tin: Dueling Heroes', 'TN23')).toBe(true);
    expect(isLimitedEditionProduct('2018 Mega-Tins', 'CT15')).toBe(true);
    expect(isLimitedEditionProduct('Collectible Tins 2012 Wave 2', 'CT09')).toBe(true);
    expect(isLimitedEditionProduct('25th Anniversary Tin: Dueling Heroes Mega Pack', 'MP23')).toBe(false);
    expect(isLimitedEditionProduct('2018 Mega-Tins Mega Pack', 'MP18')).toBe(false);
    expect(isLimitedEditionProduct('Code of the Duelist', 'COTD')).toBe(false);
  });

  it('uses a Limited price, or a tin set, to decide when there is no 1st Edition price', () => {
    expect(isLimitedEditionPrinting({ setName: '2019 Gold Sarcophagus Tin', setCode: 'TN19-EN001', number: 'TN19-EN001', priceLe: 12.69 })).toBe(true);
    expect(isLimitedEditionPrinting({ setName: '2018 Mega-Tins Mega Pack', setCode: 'MP18', number: 'MP18-EN001', price1st: 0.4 })).toBe(false);
    expect(isLimitedEditionPrinting({ setName: 'Prize Cards', number: '25YC-EN001', priceLe: 200, price1st: null })).toBe(true);
    expect(defaultOwnedEdition({ setName: '2019 Gold Sarcophagus Tin', number: 'TN19-EN001', priceLe: 12.69 }, '1st')).toBe('le');
    expect(defaultOwnedEdition({ setName: 'Metal Raiders', number: 'MRD-EN001', price1st: 20 }, '1st')).toBe('1st');
    expect(editionShortLabel('le')).toBe('Limited Edition');
  });
});

describe('Limited Edition prices and 1st Edition migration', () => {
  const tin: Card = {
    id: 'b:1',
    name: 'Blue-Eyes White Dragon',
    number: 'TN19-EN001',
    rarity: 'Prismatic Secret Rare',
    price: null,
    owned: true,
    qty: 2,
    basis: 25.38,
    ownedEdition: '1st',
    ownedPrinting: 'TN19-EN001|prismatic secret rare',
    set: '2019 Gold Sarcophagus Tin',
    printings: [{
      id: 'TN19-EN001|prismatic secret rare',
      label: '2019 Gold Sarcophagus Tin',
      number: 'TN19-EN001',
      rarity: 'Prismatic Secret Rare',
      price: null,
      price1st: null,
      priceLe: 12.69,
    }],
  };
  const col: Collection = { id: 'binder', name: 'Personal Binder', kind: 'binder', source: 'test', cards: [tin] };
  const data = (): AppData => ({ version: 1, collections: [col], trunks: [], updatedAt: '2026-12-06T00:00:00.000Z' });

  it('looks up the Limited Edition price, not 1st Edition or Unlimited', () => {
    expect(priceFor({ ...tin, ownedEdition: 'le' }, col)).toBe(12.69);
  });

  it('migrates a 1st Edition mark on a tin printing to Limited Edition without dropping quantity or basis', () => {
    const next = migrateLimitedEditionMarks(data());
    const card = next.collections[0].cards[0];
    expect(card.ownedEdition).toBe('le');
    expect(ownedEditionOf(card)).toBe('le');
    expect(card.qty).toBe(2);
    expect(card.basis).toBe(25.38);
    expect(card.owned).toBe(true);
    expect(priceFor(card, next.collections[0])).toBe(12.69);
  });

  it('leaves a real 1st Edition mark on a Mega Pack printing alone', () => {
    const pack: Card = {
      ...tin,
      id: 'b:2',
      number: 'MP18-EN001',
      set: '2018 Mega-Tins Mega Pack',
      ownedPrinting: 'MP18-EN001|ultra rare',
      printings: [{
        id: 'MP18-EN001|ultra rare',
        label: '2018 Mega-Tins Mega Pack',
        number: 'MP18-EN001',
        rarity: 'Ultra Rare',
        price: 0.2,
        price1st: 0.4,
      }],
    };
    const next = migrateLimitedEditionMarks({
      ...data(),
      collections: [{ ...col, cards: [pack] }],
    });
    expect(next.collections[0].cards[0].ownedEdition).toBe('1st');
    expect(priceFor(next.collections[0].cards[0], next.collections[0])).toBe(0.4);
  });

  it('round-trips a Limited Edition mark through a backup', () => {
    const raw = JSON.parse(JSON.stringify({
      version: 1,
      collections: [{ id: 'binder', name: 'Personal Binder', kind: 'binder', source: 'test', cards: [{ ...tin, ownedEdition: 'le', printings: undefined }] }],
      trunks: [],
      updatedAt: '2026-12-06T00:00:00.000Z',
    }));
    const back = parseBackup(raw);
    expect(back.collections[0].cards[0].ownedEdition).toBe('le');
    expect(back.collections[0].cards[0].qty).toBe(2);
  });

  it('uses the Limited Edition snapshot price for a Limited wish', () => {
    const low = wishLow(
      { setCode: 'TN19-EN001', rarity: 'Prismatic Secret Rare', edition: 'le' },
      { printings: [{ setName: '2019 Gold Sarcophagus Tin', setCode: 'TN19-EN001', rarity: 'Prismatic Secret Rare', price: null, priceLe: 12.69 }] },
    );
    expect(low?.price).toBe(12.69);
  });
});
