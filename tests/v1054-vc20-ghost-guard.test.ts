import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attachSetCards, cardsFromSetInfo, dropTypoPrefixRows, guardCollectionRows, uniqueCardIds } from '../src/lib/catalog';
import { mergeAppData } from '../src/lib/sync';
import { reducer } from '../src/lib/useStore';
import { carryOwnedByRow, rowKey, targetRowIndex } from '../src/lib/row-identity';
import { setListNeedsReload, tileProgress } from '../src/lib/stats';
import { pickOwned, type AppData, type Card, type Collection } from '../src/lib/types';
import type { CardInfo } from '../src/lib/ygo';

type Fx = { id: number; name: string; type: string; card_sets: { set_name: string; set_code: string; set_rarity: string }[] };
const load = (f: string): CardInfo[] => (JSON.parse(readFileSync(`tests/fixtures/${f}`, 'utf8')) as Fx[]).map((c) => ({
  id: c.id, name: c.name, type: c.type, desc: '', imageUrl: '',
  printings: c.card_sets.map((s) => ({ setName: s.set_name, setCode: s.set_code, rarity: s.set_rarity, price: null })),
})) as CardInfo[];
const GFP2 = 'Ghosts From the Past: The 2nd Haunting';
const gfp2Infos = load('ygoprodeck-gfp2-set.json');
const mzmuInfos = load('ygoprodeck-mzmu-set.json');

const row = (id: string, number: string, name: string, p: Partial<Card> = {}): Card => ({ id, number, name, rarity: 'Ghost Rare', price: null, owned: false, ...p });
const setCol = (id: string, name: string, setCode: string, cards: Card[], extra: Partial<Collection> = {}): Collection =>
  ({ id, name, kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode, cardsLoaded: true, cards, ...extra });
const doc = (collections: Collection[]): AppData => ({ version: 1, collections, trunks: [], updatedAt: '2026-12-08T04:00:00.000Z' });
const ids = (cards: Card[]) => cards.map((c) => c.id);
const dupCount = (cards: Card[]) => ids(cards).length - new Set(ids(cards)).size;
const ownedRows = (cards: Card[]) => cards.filter((c) => c.owned).map((c) => `${c.number} ${c.name}`).sort();

/** GFP2 as 1.0.5.4 vc18 built it: 183 real rows plus the four GTP2 typo rows, ids by position. */
function vc18Gfp2(marks: Partial<Record<string, Partial<Card>>> = {}): Collection {
  const fetched = cardsFromSetInfo(gfp2Infos, GFP2, 'GFP2', 'gfp2');
  const cards = fetched.map((c, i) => ({ ...c, id: `gfp2:${i}` }));
  const typos: [string, string][] = [['GTP2-EN178', 'Dark Armed Dragon'], ['GTP2-EN177', 'Dark Magician Girl'], ['GTP2-EN182', 'Red Dragon Archfiend'], ['GTP2-EN176', 'Red-Eyes Black Dragon']];
  for (const [code, name] of typos) cards.push(row(`gfp2:${cards.length}`, code, name));
  return setCol('gfp2', GFP2, 'GFP2', cards.map((c) => (marks[c.number] ? { ...c, ...marks[c.number] } : c)), { officialCount: 187 });
}

describe('vc20: simple typo-prefix guard everywhere rows enter', () => {
  it('fetch: the built GFP2 list has 183 rows and no GTP2', () => {
    const fetched = cardsFromSetInfo(gfp2Infos, GFP2, 'GFP2', 'gfp2');
    expect(fetched).toHaveLength(183);
    expect(fetched.some((c) => c.number.startsWith('GTP2'))).toBe(false);
  });

  it('the vc18 list has 187 rows with four GTP2 rows (the case being guarded)', () => {
    const c = vc18Gfp2();
    expect(c.cards).toHaveLength(187);
    expect(c.cards.filter((x) => x.number.startsWith('GTP2'))).toHaveLength(4);
  });

  it('set-list reload (attachSetCards) drops saved GTP2 rows, including both-marked and binder-placed ones', () => {
    const saved = vc18Gfp2({
      'GTP2-EN176': { owned: true, qty: 2, paid: 5, basis: 10, ownedUpdatedAt: '2026-12-08T03:00:00.000Z' },
      'GFP2-EN176': { owned: true, qty: 1, paid: 4, basis: 4, ownedUpdatedAt: '2026-12-08T02:00:00.000Z' },
      'GTP2-EN178': { owned: true, page: 1, slot: 3 },
      'GFP2-EN177': { owned: true, qty: 3, paid: 12.5, basis: 37.5 },
    });
    const next = attachSetCards(saved, cardsFromSetInfo(gfp2Infos, GFP2, 'GFP2', 'gfp2'));
    expect(next.cards).toHaveLength(183);
    expect(next.cards.some((c) => c.number.startsWith('GTP2'))).toBe(false);
    expect(ownedRows(next.cards)).toEqual(['GFP2-EN176 Red-Eyes Black Dragon', 'GFP2-EN177 Dark Magician Girl']);
    expect(next.cards.find((c) => c.number === 'GFP2-EN179')?.owned).toBe(false);
  });

  it('load and backup import (reducer load / replace) drop GTP2 rows', () => {
    const saved = doc([vc18Gfp2({ 'GTP2-EN178': { owned: true, page: 1, slot: 3 } })]);
    for (const type of ['load', 'replace'] as const) {
      const st = reducer({ data: doc([]), loaded: false, notice: null }, { type, data: saved });
      const g = st.data.collections[0];
      expect(g.cards).toHaveLength(183);
      expect(g.cards.some((c) => c.number.startsWith('GTP2'))).toBe(false);
    }
  });

  it('a card whose only row has another prefix is kept (Battle of Chaos Dark Magician 25TH-EN001)', () => {
    const col = setCol('bach', 'Battle of Chaos', 'BACH', [row('b:0', 'BACH-EN001', 'Albion'), row('b:1', '25TH-EN001', 'Dark Magician')]);
    expect(dropTypoPrefixRows(col)).toBe(col);
  });
});

describe('vc20: sync merge with a vc18-written remote', () => {
  // Phone: vc19/vc20 style, 183 rows, owned GFP2-EN177 Dark Magician Girl and GFP2-EN176 Red-Eyes.
  const phone = () => attachSetCards(setCol('gfp2', GFP2, 'GFP2', [], { officialCount: 187, cardsLoaded: false }), cardsFromSetInfo(gfp2Infos, GFP2, 'GFP2', 'gfp2'));
  const mark = (col: Collection, number: string, p: Partial<Card>): Collection => ({ ...col, cards: col.cards.map((c) => (c.number === number ? { ...c, ...p } : c)) });

  it('remote GTP2 rows are not re-added, ids stay unique, and no wrong cards get marked', () => {
    let local = phone();
    local = mark(local, 'GFP2-EN177', { owned: true, qty: 3, paid: 12.5, basis: 37.5, ownedUpdatedAt: '2026-12-08T01:00:00.000Z' });
    local = mark(local, 'GFP2-EN176', { owned: true, qty: 1, paid: 4, basis: 4, ownedUpdatedAt: '2026-12-08T01:00:00.000Z' });
    const remote = vc18Gfp2({
      'GTP2-EN178': { owned: true, basis: 0.36, page: 1, slot: 3, ownedUpdatedAt: '2026-12-08T03:00:00.000Z' },
      'GTP2-EN177': { owned: true, qty: 3, paid: 12.5, basis: 37.5, ownedUpdatedAt: '2026-12-08T03:00:00.000Z' },
      'GTP2-EN176': { owned: true, qty: 2, paid: 5, basis: 10, ownedUpdatedAt: '2026-12-08T03:00:00.000Z' },
    });
    const merged = guardCollectionRows(mergeAppData(doc([local]), doc([remote]))).collections[0];
    expect(merged.cards).toHaveLength(183);
    expect(merged.cards.some((c) => c.number.startsWith('GTP2'))).toBe(false);
    expect(dupCount(merged.cards)).toBe(0);
    expect(ownedRows(merged.cards)).toEqual(['GFP2-EN176 Red-Eyes Black Dragon', 'GFP2-EN177 Dark Magician Girl']);

    // applyRemote path in the store does the same
    const st = reducer({ data: doc([local]), loaded: true, notice: null }, { type: 'applyRemote', data: doc([remote]) });
    expect(st.data.collections[0].cards).toHaveLength(183);
    expect(ownedRows(st.data.collections[0].cards)).toEqual(['GFP2-EN176 Red-Eyes Black Dragon', 'GFP2-EN177 Dark Magician Girl']);

    // Opening GFP2 again (reload) keeps it stable.
    const again = attachSetCards(merged, cardsFromSetInfo(gfp2Infos, GFP2, 'GFP2', 'gfp2'));
    expect(again.cards).toHaveLength(183);
    expect(dupCount(again.cards)).toBe(0);
    expect(ownedRows(again.cards)).toEqual(['GFP2-EN176 Red-Eyes Black Dragon', 'GFP2-EN177 Dark Magician Girl']);
  });

  it('price hydration pairs rows by set code + name, so duplicate ids cannot copy a ghost mark onto another card', () => {
    // Beat's shape: GFP2-EN159 and GTP2-EN178 share id gfp2:38, GFP2-EN005 / GTP2-EN177 share gfp2:42, etc.
    const latest: Card[] = [
      row('gfp2:38', 'GFP2-EN159', 'Dark Contract with the Gate'),
      row('gfp2:42', 'GFP2-EN005', 'Decode Talker Heatsoul'),
      row('gfp2:125', 'GFP2-EN116', 'Reptilianne Lamia'),
      row('gfp2:38', 'GTP2-EN178', 'Dark Armed Dragon', { owned: true, basis: 0.36 }),
      row('gfp2:42', 'GTP2-EN177', 'Dark Magician Girl', { owned: true, qty: 3 }),
      row('gfp2:125', 'GTP2-EN176', 'Red-Eyes Black Dragon', { owned: true, qty: 2 }),
    ];
    const hydrated = latest.map((c) => ({ ...c, price: 1 }));
    const out = carryOwnedByRow(hydrated, latest, pickOwned);
    expect(ownedRows(out)).toEqual(['GTP2-EN176 Red-Eyes Black Dragon', 'GTP2-EN177 Dark Magician Girl', 'GTP2-EN178 Dark Armed Dragon']);
    // After the guard the ghost rows are gone and hydration still keeps the real marks only.
    // With the real GFP2 twins present, the guard drops the ghost rows before hydration runs.
    const withTwins = [...latest, row('gfp2:150', 'GFP2-EN179', 'Dark Armed Dragon'), row('gfp2:151', 'GFP2-EN177', 'Dark Magician Girl'), row('gfp2:152', 'GFP2-EN176', 'Red-Eyes Black Dragon')];
    const guarded = dropTypoPrefixRows(setCol('gfp2', GFP2, 'GFP2', withTwins)).cards;
    expect(guarded.some((c) => c.number.startsWith('GTP2'))).toBe(false);
    const out2 = carryOwnedByRow(guarded.map((c) => ({ ...c, price: 2 })), guarded, pickOwned);
    expect(ownedRows(out2)).toEqual([]);
  });
});

describe('vc20: reload stability for GFP2 (target 183, not YGOPRODeck 187)', () => {
  it('a built GFP2 list with officialCount 187 does not need a reload', () => {
    const built = attachSetCards(setCol('gfp2', GFP2, 'GFP2', [], { officialCount: 187, cardsLoaded: false }), cardsFromSetInfo(gfp2Infos, GFP2, 'GFP2', 'gfp2'));
    expect(built.cards).toHaveLength(183);
    expect(setListNeedsReload(built)).toBe(false);
    expect(tileProgress(built).pending).toBe(false);
    expect(tileProgress(built).total).toBe(183);
  });

  it('an unopened or compact GFP2 (cardsLoaded false) still reloads', () => {
    expect(setListNeedsReload(setCol('gfp2', GFP2, 'GFP2', [], { officialCount: 187, cardsLoaded: false }))).toBe(true);
    const compact = setCol('gfp2', GFP2, 'GFP2', [row('gfp2:0', 'GFP2-EN176', 'Red-Eyes Black Dragon', { owned: true })], { officialCount: 187, cardsLoaded: false });
    expect(setListNeedsReload(compact)).toBe(true);
  });

  it('Maze of Muertos stays 127 rows (Uria EN000 + EN074)', () => {
    const rows = cardsFromSetInfo(mzmuInfos, 'Maze of Muertos', 'MZMU', 'maze');
    expect(rows).toHaveLength(127);
    expect(rows.filter((c) => c.name === 'Uria, Lord of Searing Flames').map((c) => c.number).sort()).toEqual(['MZMU-EN000', 'MZMU-EN074']);
  });
});

describe('vc20: upgrades from earlier builds keep loading their lists', () => {
  const built = () => cardsFromSetInfo(gfp2Infos, GFP2, 'GFP2', 'gfp2');

  it('a full list saved by an older build (no cardsLoaded flag) reloads at most once, then is flagged built', () => {
    const col = setCol('gfp2', GFP2, 'GFP2', built(), { officialCount: 187, cardsLoaded: undefined });
    expect(setListNeedsReload(col)).toBe(true);
    const loaded = attachSetCards(col, built());
    expect(loaded.cardsLoaded).toBe(true);
    expect(loaded.cards).toHaveLength(183);
    expect(setListNeedsReload(loaded)).toBe(false);
  });

  it('a compact sync copy (owned ticks only, no cardsLoaded flag) still reloads and comes back complete', () => {
    const ticks = built().filter((c) => c.number === 'GFP2-EN176').map((c) => ({ ...c, owned: true }));
    const compact = setCol('gfp2', GFP2, 'GFP2', ticks, { officialCount: 187, cardsLoaded: undefined });
    expect(setListNeedsReload(compact)).toBe(true);
    const loaded = attachSetCards(compact, built());
    expect(loaded.cards).toHaveLength(183);
    expect(ownedRows(loaded.cards)).toEqual(['GFP2-EN176 Red-Eyes Black Dragon']);
    expect(setListNeedsReload(loaded)).toBe(false);
  });

  it('a compact copy flagged cardsLoaded false still reloads', () => {
    const ticks = built().slice(0, 3).map((c) => ({ ...c, owned: true }));
    expect(setListNeedsReload(setCol('gfp2', GFP2, 'GFP2', ticks, { officialCount: 187, cardsLoaded: false }))).toBe(true);
  });
});

describe('vc20: unique row ids and stable-key toggles', () => {
  it('uniqueCardIds keeps the first id and renumbers later duplicates', () => {
    const col = setCol('g', GFP2, 'GFP2', [row('g:0', 'GFP2-EN001', 'A'), row('g:1', 'GFP2-EN002', 'B'), row('g:0', 'GTP2-EN001', 'A'), row('g:1', 'GTP2-EN002', 'B')]);
    const out = uniqueCardIds(col);
    expect(dupCount(out.cards)).toBe(0);
    expect(out.cards[0].id).toBe('g:0');
    expect(out.cards[1].id).toBe('g:1');
  });

  it('a merge that would append remote rows with old ids ends with unique ids', () => {
    const local = setCol('gfp2', GFP2, 'GFP2', [row('gfp2:0', 'GFP2-EN001', 'A'), row('gfp2:1', 'GFP2-EN002', 'B')]);
    const remote = setCol('gfp2', GFP2, 'GFP2', [row('gfp2:0', 'GFP2-EN003', 'C'), row('gfp2:1', 'GFP2-EN004', 'D')]);
    const merged = guardCollectionRows(mergeAppData(doc([local]), doc([remote]))).collections[0];
    expect(merged.cards).toHaveLength(4);
    expect(dupCount(merged.cards)).toBe(0);
  });

  it('toggle with duplicate ids marks only the row named by the stable key', () => {
    const col = setCol('gfp2', GFP2, 'GFP2', [
      row('gfp2:38', 'GFP2-EN159', 'Dark Contract with the Gate'),
      row('gfp2:38', 'GTP2-EN178', 'Dark Armed Dragon'),
    ]);
    const st = { data: doc([col]), loaded: true, notice: null };
    const ghost = col.cards[1];
    const out = reducer(st, { type: 'toggle', collectionId: 'gfp2', cardId: ghost.id, rowKey: rowKey(ghost) });
    expect(out.data.collections[0].cards.map((c) => c.owned)).toEqual([false, true]);
    // Without the key and with duplicate ids, nothing is toggled rather than both rows.
    const none = reducer(st, { type: 'toggle', collectionId: 'gfp2', cardId: 'gfp2:38' });
    expect(none.data.collections[0].cards.map((c) => c.owned)).toEqual([false, false]);
  });

  it('toggle with a unique id works as before, with or without a key', () => {
    const col = setCol('gfp2', GFP2, 'GFP2', [row('gfp2:0', 'GFP2-EN001', 'A'), row('gfp2:1', 'GFP2-EN002', 'B')]);
    const st = { data: doc([col]), loaded: true, notice: null };
    expect(reducer(st, { type: 'toggle', collectionId: 'gfp2', cardId: 'gfp2:1' }).data.collections[0].cards.map((c) => c.owned)).toEqual([false, true]);
    expect(targetRowIndex(col.cards, 'gfp2:1', rowKey(col.cards[1]))).toBe(1);
  });
});
