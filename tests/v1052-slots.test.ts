import { describe, expect, it } from 'vitest';
import { parseBackup, backupDocument } from '../src/lib/backup';
import { buildBinderPages, moveBinderSlot, parsePageRange } from '../src/lib/binder-slots';
import { groupSetsByBinder, orderSetsInBinder } from '../src/lib/binders';
import { mergeImport, type ImportResult } from '../src/lib/importer';
import { matchPrintings, type SearchCard } from '../src/lib/printing-search';
import { compactForSync, mergeAppData, mergeCards } from '../src/lib/sync';
import { pickUnlimitedMarket } from '../src/lib/tcgcsv';
import {
  isLimitedEditionPrinting,
  isLimitedEditionProduct,
} from '../src/lib/limited-edition';
import type { Item } from '../src/lib/filter';
import type { AppData, Card, Collection, Trunk } from '../src/lib/types';

const card = (p: Partial<Card> & Pick<Card, 'id' | 'name'>): Card => ({
  number: 'X-001', rarity: 'Common', price: 1, owned: false, ...p,
});
const col = (p: Partial<Collection> & Pick<Collection, 'id' | 'name'>): Collection => ({
  kind: 'set', source: 'test', cards: [], ...p,
});
const item = (c: Card, collection?: Collection): Item => ({
  card: c, col: collection ?? col({ id: 'set', name: 'Set', cards: [c], pages: '1-2' }), idx: 0,
});
const doc = (p: Partial<AppData> = {}): AppData => ({
  version: 1, collections: [], trunks: [], updatedAt: '2026-12-07T00:00:00.000Z', ...p,
});

describe('parsePageRange and buildBinderPages', () => {
  it('keeps the sheet page range so empty pockets stay visible', () => {
    expect(parsePageRange('1-12')).toEqual({ start: 1, end: 12 });
    expect(parsePageRange('27–38')).toEqual({ start: 27, end: 38 });
    const a = card({ id: 'a', name: 'A', page: 1, slot: 1 });
    const pages = buildBinderPages([item(a)], '1-2');
    expect(pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pages[0].pockets[0]?.card.id).toBe('a');
    expect(pages[1].pockets.every((x) => x == null)).toBe(true);
  });
});

describe('moveBinderSlot', () => {
  const a = card({ id: 'a', name: 'A', page: 1, slot: 1 });
  const b = card({ id: 'b', name: 'B', page: 1, slot: 2 });
  const c = card({ id: 'c', name: 'C', page: 1, slot: 3 });

  it('swaps two slots on the same page and stamps slotUpdatedAt', () => {
    const next = moveBinderSlot([a, b, c], { page: 1, slot: 1 }, { page: 1, slot: 3 }, '2026-12-07T10:00:00.000Z');
    expect(next.find((x) => x.id === 'a')).toMatchObject({ page: 1, slot: 3, slotUpdatedAt: '2026-12-07T10:00:00.000Z' });
    expect(next.find((x) => x.id === 'c')).toMatchObject({ page: 1, slot: 1, slotUpdatedAt: '2026-12-07T10:00:00.000Z' });
    expect(next.find((x) => x.id === 'b')).toMatchObject({ page: 1, slot: 2 });
    expect(next.find((x) => x.id === 'b')?.slotUpdatedAt).toBeUndefined();
  });

  it('moves a card several pages away into an empty slot and leaves a hole', () => {
    const next = moveBinderSlot([a, b, c], { page: 1, slot: 2 }, { page: 5, slot: 9 }, '2026-12-07T10:00:01.000Z');
    expect(next.find((x) => x.id === 'b')).toMatchObject({ page: 5, slot: 9 });
    expect(next.filter((x) => x.page === 1 && x.slot === 2)).toEqual([]);
    const pages = buildBinderPages(next.map((x) => item(x)), '1-5');
    expect(pages.find((p) => p.page === 5)?.pockets[8]?.card.id).toBe('b');
    expect(pages.find((p) => p.page === 1)?.pockets[1]).toBeNull();
  });

  it('is a no-op when the destination is the same pocket', () => {
    expect(moveBinderSlot([a], { page: 1, slot: 1 }, { page: 1, slot: 1 }, 't')).toEqual([a]);
  });
});

describe('slot order persists through backup, sync and sheet reimport', () => {
  const moved = card({ id: 'a', name: 'A', number: 'COTD-EN001', page: 5, slot: 9, slotUpdatedAt: '2026-12-07T10:00:00.000Z', owned: true });
  const collection = col({
    id: 'cotd', name: 'Code of the Duelist', setCode: 'COTD', trunk: 'Trunk Vol. 1', pages: '1-12',
    cards: [moved, card({ id: 'b', name: 'B', number: 'COTD-EN002', page: 1, slot: 1 })],
  });
  const trunks: Trunk[] = [{ name: 'Trunk Vol. 1', sets: [{ name: 'Code of the Duelist', code: 'COTD', pages: '1-12' }] }];
  const data = doc({ collections: [collection], trunks });

  it('round-trips page, slot and slotUpdatedAt through a JSON backup', () => {
    const back = parseBackup(JSON.parse(JSON.stringify(backupDocument(data))));
    expect(back.collections[0].cards.find((c) => c.id === 'a')).toMatchObject({ page: 5, slot: 9, slotUpdatedAt: '2026-12-07T10:00:00.000Z' });
    expect(back.trunks).toEqual(trunks);
    expect(back.collections[0].pages).toBe('1-12');
    expect(back.collections[0].trunk).toBe('Trunk Vol. 1');
  });

  it('keeps the newer slot change on GitHub sync and does not drop trunks or pages', () => {
    const local = doc({
      collections: [collection],
      trunks,
      updatedAt: '2026-12-07T11:00:00.000Z',
    });
    const remote = doc({
      collections: [col({
        ...collection,
        cards: [card({ id: 'a', name: 'A', number: 'COTD-EN001', page: 1, slot: 1, slotUpdatedAt: '2026-12-07T09:00:00.000Z', owned: true })],
      })],
      trunks: [],
      updatedAt: '2026-12-07T09:00:00.000Z',
    });
    const merged = mergeAppData(local, remote);
    const a = merged.collections[0].cards.find((c) => c.name === 'A')!;
    expect(a).toMatchObject({ page: 5, slot: 9, slotUpdatedAt: '2026-12-07T10:00:00.000Z' });
    expect(merged.trunks.map((t) => t.name)).toEqual(['Trunk Vol. 1']);
    expect(merged.collections[0].pages).toBe('1-12');
    expect(compactForSync(merged).collections[0].cards.find((c) => c.name === 'A')?.page).toBe(5);
  });

  it('prefers the later slotUpdatedAt when merging two card lists', () => {
    const older = card({ id: 'a', name: 'A', page: 1, slot: 1, slotUpdatedAt: '2026-12-07T08:00:00.000Z' });
    const newer = card({ id: 'a', name: 'A', page: 8, slot: 4, slotUpdatedAt: '2026-12-07T12:00:00.000Z' });
    expect(mergeCards([older], [newer])[0]).toMatchObject({ page: 8, slot: 4, slotUpdatedAt: '2026-12-07T12:00:00.000Z' });
    expect(mergeCards([newer], [older])[0]).toMatchObject({ page: 8, slot: 4 });
  });

  it('keeps a user slot move on sheet reimport and still applies trunks and page ranges', () => {
    const incoming: ImportResult = {
      collections: [col({
        id: 'cotd', name: 'Code of the Duelist', setCode: 'COTD',
        cards: [card({ id: 'a', name: 'A', number: 'COTD-EN001', page: 1, slot: 1, owned: false })],
      })],
      trunks: [{ name: 'Trunk Vol. 1', sets: [{ name: 'Code of the Duelist', code: 'COTD', pages: '1-12' }] }],
      summary: { collections: [], trunks: 1, skippedTabs: [], skippedRows: 0 },
    };
    const next = mergeImport(data, incoming, true);
    const a = next.collections[0].cards.find((c) => c.name === 'A')!;
    expect(a).toMatchObject({ page: 5, slot: 9, slotUpdatedAt: '2026-12-07T10:00:00.000Z', owned: true });
    expect(next.collections[0].trunk).toBe('Trunk Vol. 1');
    expect(next.collections[0].pages).toBe('1-12');
    expect(next.trunks).toEqual(incoming.trunks);
  });
});

describe('binder set order defaults to starting page (nit 3)', () => {
  const collections: Collection[] = [
    col({ id: 'betb', name: 'Beyond the Brave', setCode: 'BETB', trunk: 'Trunk Vol. 1', pages: '27-38' }),
    col({ id: 'cotd', name: 'Code of the Duelist', setCode: 'COTD', trunk: 'Trunk Vol. 1', pages: '1-12' }),
    col({ id: 'mams', name: 'Magnificent Maestros', setCode: 'MAMS', trunk: 'Trunk Vol. 1', pages: '13-26' }),
  ];

  it('lists COTD, MAMS, BETB even when the sheet Order column is COTD, BETB, MAMS', () => {
    const trunks: Trunk[] = [{
      name: 'Trunk Vol. 1',
      sets: [
        { name: 'Code of the Duelist', code: 'COTD', pages: '1-12' },
        { name: 'Beyond the Brave', code: 'BETB', pages: '27-38' },
        { name: 'Magnificent Maestros', code: 'MAMS', pages: '13-26' },
      ],
    }];
    expect(groupSetsByBinder(collections, trunks)[0].cols.map((c) => c.setCode)).toEqual(['COTD', 'MAMS', 'BETB']);
  });

  it('uses a user-set manual order when that is stored', () => {
    const trunk: Trunk = {
      name: 'Trunk Vol. 1',
      order: 'manual',
      sets: [
        { name: 'Beyond the Brave', code: 'BETB', pages: '27-38' },
        { name: 'Code of the Duelist', code: 'COTD', pages: '1-12' },
      ],
    };
    expect(orderSetsInBinder(collections, trunk).map((c) => c.setCode)).toEqual(['BETB', 'COTD', 'MAMS']);
  });
});

describe('add-to-binder ranks the official hyphenated name first (nit 2)', () => {
  const xyz: SearchCard = {
    name: 'XYZ-Dragon Cannon',
    printings: [{ setName: 'Magician\'s Force', setCode: 'MFC-006', rarity: 'Ultra Rare', price: 8 }],
  };
  const vwxyz: SearchCard = {
    name: 'VWXYZ-Dragon Catapult Cannon',
    printings: [{ setName: 'Elemental Energy', setCode: 'EEN-EN031', rarity: 'Ultra Rare', price: 4 }],
  };

  it('lists XYZ-Dragon Cannon first for xyz-dragon cannon and XYZ-Dragon Cannon', () => {
    for (const q of ['xyz-dragon cannon', 'XYZ-Dragon Cannon', 'xyz dragon cannon']) {
      const hits = matchPrintings([vwxyz, xyz], q);
      expect(hits[0].name, q).toBe('XYZ-Dragon Cannon');
      expect(hits.map((h) => h.name), q).toContain('VWXYZ-Dragon Catapult Cannon');
    }
  });
});

describe('Limited Edition tin nits 4 and 5, and 1st-Edition-only snapshot prices', () => {
  it('treats ZTIN and Premium Collection Tin as Limited even when a 1st price exists', () => {
    expect(isLimitedEditionPrinting({ setName: 'Zexal Collection Tin', setCode: 'ZTIN', number: 'ZTIN-EN001', price1st: 3.5 })).toBe(true);
    expect(isLimitedEditionPrinting({ setName: 'Premium Collection Tin', setCode: 'PRC1', number: 'PRC1-EN001', price1st: 2 })).toBe(true);
    expect(isLimitedEditionProduct('Premium Collection Tin', 'PRC1')).toBe(true);
  });

  it('does not label Collectible Tins 2003 as Limited when only an Unlimited price exists', () => {
    expect(isLimitedEditionPrinting({ setName: 'Collectible Tins 2003', setCode: 'BPT', number: 'BPT-001', priceLe: null, price1st: null })).toBe(false);
    expect(isLimitedEditionPrinting({ setName: 'Collectible Tins 2002', setCode: 'BPT', number: 'BPT-001', priceLe: 15 })).toBe(true);
  });

  it('keeps a lone 1st Edition market row as the Unlimited snapshot price', () => {
    expect(pickUnlimitedMarket([{ productId: 1, marketPrice: 2.75, subTypeName: '1st Edition' }])).toBe(2.75);
    expect(pickUnlimitedMarket([
      { productId: 2, marketPrice: 12.69, subTypeName: 'Limited' },
      { productId: 2, marketPrice: 80, subTypeName: 'Normal' },
    ])).toBeNull();
  });
});
