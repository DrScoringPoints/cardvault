import { describe, expect, it } from 'vitest';
import { parseBackup, backupDocument } from '../src/lib/backup';
import { assignStableSlots, buildBinderPages, clampMoveTo, maxMovePage, moveBinderSlot, normalizeBinderSlots, parseMoveTo, parsePageRange } from '../src/lib/binder-slots';
import { groupSetsByBinder, orderSetsInBinder } from '../src/lib/binders';
import { mergeImport, type ImportResult } from '../src/lib/importer';
import { matchPrintings, type SearchCard } from '../src/lib/printing-search';
import { compactForSync, mergeAppData, mergeCards } from '../src/lib/sync';
import { applyFilters, itemsOf } from '../src/lib/filter';
import { cardsPersistEqual, reducer } from '../src/lib/useStore';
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

function named(id: string, page: number, slot: number): Card {
  return card({ id, name: id.toUpperCase(), page, slot });
}

describe('moveBinderSlot inserts like a real binder', () => {
  const at = '2026-12-07T10:00:00.000Z';
  const a = named('a', 1, 1);
  const b = named('b', 1, 2);
  const c = named('c', 1, 3);
  const d = named('d', 1, 4);

  it('moves a card forward on the same page and closes the hole (A onto C: B, C, A, D)', () => {
    const next = moveBinderSlot([a, b, c, d], { page: 1, slot: 1 }, { page: 1, slot: 3 }, at);
    expect(next.map((x) => `${x.id}@${x.page}-${x.slot}`).sort()).toEqual(['a@1-3', 'b@1-1', 'c@1-2', 'd@1-4'].sort());
    expect(next.find((x) => x.id === 'a')?.slotUpdatedAt).toBe(at);
    expect(next.find((x) => x.id === 'b')?.slotUpdatedAt).toBe(at);
    expect(next.find((x) => x.id === 'c')?.slotUpdatedAt).toBe(at);
    expect(next.find((x) => x.id === 'd')?.slotUpdatedAt).toBeUndefined();
  });

  it('moves a card backward on the same page and pushes later cards down (D onto A: D, A, B, C)', () => {
    const next = moveBinderSlot([a, b, c, d], { page: 1, slot: 4 }, { page: 1, slot: 1 }, at);
    expect(next.find((x) => x.id === 'd')).toMatchObject({ page: 1, slot: 1, slotUpdatedAt: at });
    expect(next.find((x) => x.id === 'a')).toMatchObject({ page: 1, slot: 2, slotUpdatedAt: at });
    expect(next.find((x) => x.id === 'b')).toMatchObject({ page: 1, slot: 3, slotUpdatedAt: at });
    expect(next.find((x) => x.id === 'c')).toMatchObject({ page: 1, slot: 4, slotUpdatedAt: at });
  });

  it('rolls slot 9 onto page 2 slot 1 when inserting onto a full page 1', () => {
    const p1 = Array.from({ length: 9 }, (_, i) => named(String.fromCharCode(97 + i), 1, i + 1));
    const later = named('j', 3, 1);
    const next = moveBinderSlot([...p1, later], { page: 3, slot: 1 }, { page: 1, slot: 1 }, at);
    expect(next.find((x) => x.id === 'j')).toMatchObject({ page: 1, slot: 1 });
    expect(next.find((x) => x.id === 'a')).toMatchObject({ page: 1, slot: 2 });
    expect(next.find((x) => x.id === 'i')).toMatchObject({ page: 2, slot: 1, slotUpdatedAt: at });
    const pages = buildBinderPages(next.map((x) => item(x)), '1-3');
    expect(pages.find((p) => p.page === 2)?.pockets[0]?.card.id).toBe('i');
  });

  it('grows a new page when a card is moved to last page + 1 on an unranged binder', () => {
    const p1 = Array.from({ length: 9 }, (_, i) => named(String.fromCharCode(97 + i), 1, i + 1));
    expect(maxMovePage(p1.map((c) => ({ page: c.page! })))).toBe(2);
    const next = moveBinderSlot(p1, { page: 1, slot: 9 }, { page: 2, slot: 1 }, at);
    expect(next.find((x) => x.id === 'i')).toMatchObject({ page: 2, slot: 1, slotUpdatedAt: at });
    expect(next.find((x) => x.page === 1 && x.slot === 9)).toBeUndefined();
    const pages = buildBinderPages(next.map((x) => item(x)));
    expect(pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pages.find((p) => p.page === 2)?.pockets[0]?.card.id).toBe('i');
    expect(moveBinderSlot(p1, { page: 1, slot: 9 }, { page: 99, slot: 1 }, at)).toBe(p1);
  });

  it('stops the ripple at the first empty slot instead of shifting the whole binder', () => {
    const p1 = Array.from({ length: 9 }, (_, i) => named(String.fromCharCode(97 + i), 1, i + 1));
    const k = named('k', 2, 3);
    const next = moveBinderSlot([...p1, k], { page: 2, slot: 3 }, { page: 1, slot: 1 }, at);
    expect(next.find((x) => x.id === 'k')).toMatchObject({ page: 1, slot: 1 });
    expect(next.find((x) => x.id === 'i')).toMatchObject({ page: 2, slot: 1 });
    // page 2 slot 1 was empty and absorbs i; k's old slot is vacated and nothing after the empty moves (k was picked up)
    expect(next.find((x) => x.page === 2 && x.slot === 3)).toBeUndefined();
  });

  it('places a card in an empty slot and closes the vacated hole', () => {
    const next = moveBinderSlot([a, b, c], { page: 1, slot: 2 }, { page: 5, slot: 9 }, at, undefined, '1-5');
    expect(next.find((x) => x.id === 'b')).toMatchObject({ page: 5, slot: 9, slotUpdatedAt: at });
    expect(next.find((x) => x.id === 'c')).toMatchObject({ page: 1, slot: 2, slotUpdatedAt: at });
    expect(next.find((x) => x.id === 'a')).toMatchObject({ page: 1, slot: 1 });
    const pages = buildBinderPages(next.map((x) => item(x)), '1-5');
    expect(pages.find((p) => p.page === 5)?.pockets[8]?.card.id).toBe('b');
    expect(pages.find((p) => p.page === 1)?.pockets[1]?.card.id).toBe('c');
  });

  it('pins previously loose cards that shift and stamps slotUpdatedAt on each', () => {
    const loose = card({ id: 'loose', name: 'Loose' }); // no page/slot yet
    const pinned = named('a', 1, 1);
    const col = { id: 'set', name: 'Set', kind: 'set' as const, source: 'test', pages: '1-2', cards: [pinned, loose] };
    const items = [item(pinned, col), item(loose, col)];
    const layout = buildBinderPages(items, '1-2');
    let from = { page: 0, slot: 0 };
    for (const p of layout) {
      p.pockets.forEach((it, i) => { if (it?.card.id === 'loose') from = { page: p.page, slot: i + 1 }; });
    }
    expect(from.page).toBeGreaterThan(0);
    const next = moveBinderSlot([pinned, loose], from, { page: 1, slot: 1 }, at, layout, '1-2');
    expect(next.find((x) => x.id === 'loose')).toMatchObject({ page: 1, slot: 1, slotUpdatedAt: at });
    expect(next.find((x) => x.id === 'a')).toMatchObject({ page: 1, slot: 2, slotUpdatedAt: at });
  });

  it('keeps a ranged set inside its own pages and rejects a Move past the cap', () => {
    expect(maxMovePage([{ page: 1 }, { page: 12 }], '1-12')).toBe(12);
    expect(clampMoveTo({ page: 99, slot: 1 }, 12)).toBeNull();
    expect(clampMoveTo({ page: 1.5, slot: 1 }, 12)).toBeNull();
    expect(clampMoveTo({ page: 0, slot: 1 }, 12)).toBeNull();
    expect(clampMoveTo({ page: 12, slot: 1 }, 12)).toEqual({ page: 12, slot: 1 });
    const cards = [a, b, c];
    expect(moveBinderSlot(cards, { page: 1, slot: 1 }, { page: 99, slot: 1 }, at, undefined, '1-12')).toBe(cards);
    const next = moveBinderSlot(cards, { page: 1, slot: 1 }, { page: 12, slot: 1 }, at, undefined, '1-12');
    expect(next.find((x) => x.id === 'a')).toMatchObject({ page: 12, slot: 1, slotUpdatedAt: at });
    expect(next.every((x) => (x.page ?? 0) <= 12)).toBe(true);
  });

  it('is a no-op when the destination is the same pocket and keeps the same array', () => {
    const cards = [a];
    expect(moveBinderSlot(cards, { page: 1, slot: 1 }, { page: 1, slot: 1 }, at)).toBe(cards);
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

  it('ignores the trunks.sets Order column and does not keep a manual trunk.order field', () => {
    expect(orderSetsInBinder(collections, {
      name: 'Trunk Vol. 1',
      sets: [
        { name: 'Beyond the Brave', code: 'BETB', pages: '27-38' },
        { name: 'Code of the Duelist', code: 'COTD', pages: '1-12' },
      ],
    }).map((c) => c.setCode)).toEqual(['COTD', 'MAMS', 'BETB']);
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

describe('setCards does not bump updatedAt on no-op or printings-only writes', () => {
  const cards: Card[] = [card({ id: 'a', name: 'A', page: 1, slot: 1, slotUpdatedAt: '2026-12-07T08:00:00.000Z' })];
  const collection = col({
    id: 'cotd', name: 'Code of the Duelist', cards, cardsLoaded: true, updatedAt: '2026-12-07T08:00:00.000Z',
  });
  const data = doc({ collections: [collection], updatedAt: '2026-12-07T08:00:00.000Z' });
  const st = { data, loaded: true, notice: null };

  it('returns the same state when the cards are unchanged', () => {
    const next = reducer(st, { type: 'setCards', collectionId: 'cotd', cards: [...cards] });
    expect(next).toBe(st);
    expect(next.data.updatedAt).toBe('2026-12-07T08:00:00.000Z');
    expect(next.data.collections[0].updatedAt).toBe('2026-12-07T08:00:00.000Z');
  });

  it('updates printings without bumping collection or document updatedAt', () => {
    const withPrint = [{ ...cards[0], printings: [{ id: 'x', label: 'LOB', number: 'LOB-001', rarity: 'Ultra Rare', price: 1 }] }];
    expect(cardsPersistEqual(cards, withPrint)).toBe(true);
    const next = reducer(st, { type: 'setCards', collectionId: 'cotd', cards: withPrint });
    expect(next.data.updatedAt).toBe('2026-12-07T08:00:00.000Z');
    expect(next.data.collections[0].updatedAt).toBe('2026-12-07T08:00:00.000Z');
    expect(next.data.collections[0].cards[0].printings?.[0].id).toBe('x');
  });

  it('bumps updatedAt when a slot actually changes', () => {
    const moved = [{ ...cards[0], page: 2, slot: 1, slotUpdatedAt: '2026-12-07T12:00:00.000Z' }];
    const next = reducer(st, { type: 'setCards', collectionId: 'cotd', cards: moved });
    expect(next.data.updatedAt).not.toBe('2026-12-07T08:00:00.000Z');
    expect(next.data.collections[0].updatedAt).not.toBe('2026-12-07T08:00:00.000Z');
    expect(next.data.collections[0].cards[0].page).toBe(2);
  });
});


describe('Move dialog page input', () => {
  it('accepts whole numbers in range and explains anything else', () => {
    expect(parseMoveTo('12', '1', 12)).toEqual({ ok: { page: 12, slot: 1 } });
    expect(parseMoveTo('1', '9', 12)).toEqual({ ok: { page: 1, slot: 9 } });
    expect(parseMoveTo('99', '1', 12)).toEqual({ error: 'Page must be between 1 and 12.' });
    expect(parseMoveTo('1.5', '1', 12)).toEqual({ error: 'Enter a whole page number from 1 to 12.' });
    expect(parseMoveTo('0', '1', 12)).toEqual({ error: 'Page must be between 1 and 12.' });
    expect(parseMoveTo('', '1', 12)).toEqual({ error: 'Enter a whole page number from 1 to 12.' });
  });
});

describe('filtered Move uses the full card list (Trickstar / Code of the Duelist repro)', () => {
  const at = '2026-12-07T10:00:00.000Z';
  const page1 = [
    ['vendread', 'Vendread Houndhorde', 'COTD-EN000'],
    ['wizard', 'Cyberse Wizard', 'COTD-EN001'],
    ['backup', 'Backup Secretary', 'COTD-EN002'],
    ['stack', 'Stack Reviver', 'COTD-EN003'],
    ['launcher', 'Launcher Commander', 'COTD-EN004'],
    ['salvagent', 'Salvagent Driver', 'COTD-EN005'],
    ['lilybell', 'Trickstar Lilybell', 'COTD-EN006'],
    ['lycoris', 'Trickstar Lycoris', 'COTD-EN007'],
    ['candina', 'Trickstar Candina', 'COTD-EN008'],
  ].map(([id, name, number], i) => card({ id, name, number, page: 1, slot: i + 1, owned: i >= 3 && i <= 7 }));

  it('moves Trickstar Candina to p1 s1 without sharing the slot with the hidden card', () => {
    const collection = col({
      id: 'cotd', name: 'Code of the Duelist', setCode: 'COTD', pages: '1-12', cards: page1, trunk: 'Trunk Vol. 1',
    });
    const all = itemsOf([collection]);
    const shown = applyFilters(all, { q: 'Trickstar', status: 'all', rarity: '', sort: 'sheet', groupBy: 'none' });
    expect(shown.map((s) => s.card.name)).toEqual(['Trickstar Lilybell', 'Trickstar Lycoris', 'Trickstar Candina']);
    const next = moveBinderSlot(collection.cards, { page: 1, slot: 9 }, { page: 1, slot: 1 }, at, buildBinderPages(all, '1-12'), '1-12');
    const keys = next.map((c) => `${c.page}-${c.slot}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(next.find((c) => c.id === 'candina')).toMatchObject({ page: 1, slot: 1, slotUpdatedAt: at });
    expect(next.find((c) => c.id === 'vendread')).toMatchObject({ page: 1, slot: 2, slotUpdatedAt: at });
    expect(next.find((c) => c.id === 'lilybell')).toMatchObject({ page: 1, slot: 8 });
    expect(next.find((c) => c.page === 1 && c.slot === 9)?.id).toBe('lycoris');
    expect(next).toHaveLength(9);
  });
});

describe('normalizeBinderSlots after a sync merge', () => {
  it('lets the later slotUpdatedAt keep the pocket and shifts the other card', () => {
    const early = card({ id: 'early', name: 'Early', page: 1, slot: 1, slotUpdatedAt: '2026-12-07T09:00:00.000Z' });
    const late = card({ id: 'late', name: 'Late', page: 1, slot: 1, slotUpdatedAt: '2026-12-07T11:00:00.000Z' });
    const other = card({ id: 'other', name: 'Other', page: 1, slot: 3 });
    const next = normalizeBinderSlots([early, late, other], '1-12');
    expect(next.find((c) => c.id === 'late')).toMatchObject({ page: 1, slot: 1, slotUpdatedAt: '2026-12-07T11:00:00.000Z' });
    expect(next.find((c) => c.id === 'early')).toMatchObject({ page: 1, slot: 2, slotUpdatedAt: '2026-12-07T09:00:00.000Z' });
    expect(next.find((c) => c.id === 'other')).toMatchObject({ page: 1, slot: 3 });
    const keys = next.map((c) => `${c.page}-${c.slot}`);
    expect(new Set(keys).size).toBe(3);
  });

  it('repairs a duplicate slot produced by merging two devices', () => {
    const local = doc({
      collections: [col({
        id: 'cotd', name: 'Code of the Duelist', pages: '1-12',
        cards: [
          card({ id: 'a', name: 'A', number: 'COTD-EN001', page: 1, slot: 1, slotUpdatedAt: '2026-12-07T11:00:00.000Z' }),
          card({ id: 'b', name: 'B', number: 'COTD-EN002', page: 1, slot: 2, slotUpdatedAt: '2026-12-07T08:00:00.000Z' }),
        ],
        updatedAt: '2026-12-07T11:00:00.000Z',
      })],
      updatedAt: '2026-12-07T11:00:00.000Z',
    });
    const remote = doc({
      collections: [col({
        id: 'cotd', name: 'Code of the Duelist', pages: '1-12',
        cards: [
          card({ id: 'a', name: 'A', number: 'COTD-EN001', page: 1, slot: 3, slotUpdatedAt: '2026-12-07T08:00:00.000Z' }),
          card({ id: 'b', name: 'B', number: 'COTD-EN002', page: 1, slot: 1, slotUpdatedAt: '2026-12-07T10:00:00.000Z' }),
        ],
        updatedAt: '2026-12-07T10:00:00.000Z',
      })],
      updatedAt: '2026-12-07T10:00:00.000Z',
    });
    const merged = mergeAppData(local, remote);
    const cards = merged.collections[0].cards;
    const a = cards.find((c) => c.id === 'a')!;
    const b = cards.find((c) => c.id === 'b')!;
    // A has the later stamp at 1-1; B also wanted 1-1 from the remote move. A wins, B shifts.
    expect(a).toMatchObject({ page: 1, slot: 1, slotUpdatedAt: '2026-12-07T11:00:00.000Z' });
    expect(`${b.page}-${b.slot}`).not.toBe('1-1');
    expect(new Set(cards.map((c) => `${c.page}-${c.slot}`)).size).toBe(cards.length);
  });
});

describe('assignStableSlots pins loose cards inside the page range once', () => {
  const at = '2026-12-07T10:00:00.000Z';

  it('fills the first empty pockets in the range in list order and is a no-op the second time', () => {
    const pinned = card({ id: 'a', name: 'A', page: 1, slot: 2 });
    const looseB = card({ id: 'b', name: 'B' });
    const looseC = card({ id: 'c', name: 'C' });
    const cards = [pinned, looseB, looseC];
    const first = assignStableSlots(cards, '1-2', at);
    expect(first.find((c) => c.id === 'b')).toMatchObject({ page: 1, slot: 1, slotUpdatedAt: at });
    expect(first.find((c) => c.id === 'c')).toMatchObject({ page: 1, slot: 3, slotUpdatedAt: at });
    expect(first.find((c) => c.id === 'a')).toMatchObject({ page: 1, slot: 2 });
    expect(first.find((c) => c.id === 'a')?.slotUpdatedAt).toBeUndefined();
    expect(assignStableSlots(first, '1-2', '2026-12-07T12:00:00.000Z')).toBe(first);
    const layout = buildBinderPages(first.map((c) => item(c)), '1-2');
    expect(layout.map((p) => p.page)).toEqual([1, 2]);
    expect(layout[0].pockets[0]?.card.id).toBe('b');
    expect(layout[0].pockets[1]?.card.id).toBe('a');
    expect(layout[0].pockets[2]?.card.id).toBe('c');
    expect(layout[1].pockets.every((x) => x == null)).toBe(true);
  });

  it('lays unpinned cards inside the range instead of after it, even before they are stamped', () => {
    const pinned = card({ id: 'a', name: 'A', page: 1, slot: 1 });
    const loose = card({ id: 'loose', name: 'Loose' });
    const pages = buildBinderPages([item(pinned), item(loose)], '1-2');
    expect(pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pages[0].pockets[1]?.card.id).toBe('loose');
    expect(pages.every((p) => p.page <= 2)).toBe(true);
  });
});
