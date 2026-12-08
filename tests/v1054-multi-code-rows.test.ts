import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attachSetCards, cardsFromSetInfo, dropTypoPrefixRows } from '../src/lib/catalog';
import { applySetGroupPrintings } from '../src/lib/hydrate-printings';
import { setRarityVariants, ygoPrintingId } from '../src/lib/printings';
import { buildPriceIndex, type ReprintPriceSnapshot } from '../src/lib/tcgcsv';
import type { Card, Collection } from '../src/lib/types';
import type { CardInfo, Printing } from '../src/lib/ygo';

const fixture = JSON.parse(readFileSync('tests/fixtures/ygoprodeck-multi-code.json', 'utf8')) as Record<string, { id: number; name: string; type: string; card_sets: { set_name: string; set_code: string; set_rarity: string }[] }>;
const snapshot = JSON.parse(readFileSync('public/tcgcsv-prices.json', 'utf8')) as ReprintPriceSnapshot;
const idx = buildPriceIndex(snapshot);

function info(name: string): CardInfo {
  const f = fixture[name];
  const printings: Printing[] = f.card_sets.map((s) => ({ setName: s.set_name, setCode: s.set_code, rarity: s.set_rarity, price: null }));
  return { id: f.id, name: f.name, type: f.type, desc: '', imageUrl: '', printings } as CardInfo;
}

const setCol = (id: string, name: string, setCode: string, cards: Card[], officialCount?: number): Collection =>
  ({ id, name, kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode, cardsLoaded: true, cards, ...(officialCount ? { officialCount } : {}) });

describe('one row per distinct set code (Uria in Maze of Muertos: MZMU-EN000 Starlight, MZMU-EN074 Rare)', () => {
  const infos = [info('Maiden in Love'), info('Uria, Lord of Searing Flames')];

  it('Uria gets two rows, one per code, each with its own rarity', () => {
    const rows = cardsFromSetInfo(infos, 'Maze of Muertos', 'MZMU', 'maze-of-muertos');
    const uria = rows.filter((r) => r.name === 'Uria, Lord of Searing Flames');
    expect(uria.map((r) => `${r.number} ${r.rarity}`)).toEqual(['MZMU-EN000 Starlight Rare', 'MZMU-EN074 Rare']);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });

  it('Maiden in Love (same code, two rarities) is still one row with both rarity printings', () => {
    const rows = cardsFromSetInfo(infos, 'Maze of Muertos', 'MZMU', 'maze-of-muertos');
    const maiden = rows.filter((r) => r.name === 'Maiden in Love');
    expect(maiden).toHaveLength(1);
    const [card] = applySetGroupPrintings(maiden, idx, 'Maze of Muertos', { sameCodeRarities: true });
    expect(setRarityVariants(card).map((p) => p.id).sort()).toEqual([ygoPrintingId('MZMU-EN020', "Collector's Rare"), ygoPrintingId('MZMU-EN020', 'Super Rare')].sort());
  });

  it('a saved Starlight mark on the EN000 row stays there and is not copied to the new EN074 row', () => {
    const starlight = ygoPrintingId('MZMU-EN000', 'Starlight Rare');
    const saved: Card = { id: 'maze-of-muertos:1', number: 'MZMU-EN000', name: 'Uria, Lord of Searing Flames', rarity: 'Starlight Rare', price: null, owned: true, ownedPrinting: starlight, ownedUpdatedAt: '2026-12-06T00:00:00.000Z' };
    const col = setCol('maze-of-muertos', 'Maze of Muertos', 'MZMU', [saved], 127);
    const incoming = cardsFromSetInfo(infos, 'Maze of Muertos', 'MZMU', 'maze-of-muertos');
    const next = attachSetCards(col, incoming);
    const uria = next.cards.filter((r) => r.name === 'Uria, Lord of Searing Flames');
    expect(uria).toHaveLength(2);
    expect(uria[0].number).toBe('MZMU-EN000');
    expect(uria[0].owned).toBe(true);
    expect(uria[0].ownedPrinting).toBe(starlight);
    expect(uria[1].number).toBe('MZMU-EN074');
    expect(uria[1].owned).toBe(false);
  });

  it('Magnificent Maestros: Unchained Soul Lord of Yama EN100 and EN125 are separate rows; EN125 keeps its two rarities', () => {
    const rows = cardsFromSetInfo([info('Unchained Soul Lord of Yama')], 'Magnificent Maestros', 'MAMS', 'mams');
    expect(rows.map((r) => r.number)).toEqual(['MAMS-EN100', 'MAMS-EN125']);
    const rarities = (rows[1].printings ?? []).map((p) => p.rarity).sort();
    expect(rarities).toEqual(['Starlight Rare', 'Ultra Rare']);
  });

  it('regional code variants (DCR-030 / DCR-EN030) stay one row', () => {
    const regional = { id: 1, name: 'Dark Hole', type: '', desc: '', imageUrl: '', printings: [
      { setName: 'Dark Crisis', setCode: 'DCR-030', rarity: 'Common', price: null },
      { setName: 'Dark Crisis', setCode: 'DCR-EN030', rarity: 'Common', price: null },
    ] } as CardInfo;
    expect(cardsFromSetInfo([regional], 'Dark Crisis', 'DCR', 'dcr')).toHaveLength(1);
  });

  it('a code cross-listed on two different cards (BLCR crystal beasts) does not add rows', () => {
    const mk = (id: number, name: string, codes: string[]) => ({ id, name, type: '', desc: '', imageUrl: '', printings: codes.map((c) => ({ setName: 'Battles of Legend: Crystal Revenge', setCode: c, rarity: 'Secret Rare', price: null })) }) as CardInfo;
    const rows = cardsFromSetInfo([
      mk(1, 'Advanced Crystal Beast Cobalt Eagle', ['BLCR-EN015', 'BLCR-EN016']),
      mk(2, 'Advanced Crystal Beast Sapphire Pegasus', ['BLCR-EN015', 'BLCR-EN016']),
    ], 'Battles of Legend: Crystal Revenge', 'BLCR', 'blcr');
    expect(rows).toHaveLength(2);
  });
});

describe('extra rows keep the set\'s own code prefix (GFP2 vs YGOPRODeck typo GTP2)', () => {
  type Raw = { id: number; name: string; type: string; card_sets: { set_name: string; set_code: string; set_rarity: string }[] };
  const gfp2 = JSON.parse(readFileSync('tests/fixtures/ygoprodeck-gfp2-gtp2-typos.json', 'utf8')) as Raw[];
  const infos: CardInfo[] = gfp2.map((f) => ({
    id: f.id, name: f.name, type: f.type, desc: '', imageUrl: '',
    printings: f.card_sets.map((x) => ({ setName: x.set_name, setCode: x.set_code, rarity: x.set_rarity, price: null })),
  }) as CardInfo);

  it('the four cards with a GTP2 typo code get one row each, with their real GFP2 code', () => {
    const rows = cardsFromSetInfo(infos, 'Ghosts From the Past: The 2nd Haunting', 'GFP2', 'gfp2');
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => `${r.name} ${r.number}`).sort()).toEqual([
      'Dark Armed Dragon GFP2-EN179',
      'Dark Magician Girl GFP2-EN177',
      'Red Dragon Archfiend GFP2-EN182',
      'Red-Eyes Black Dragon GFP2-EN176',
    ]);
    expect(rows.some((r) => r.number.toUpperCase().startsWith('GTP2'))).toBe(false);
  });

  it('with no stored set code, the prefix most cards use is the set prefix', () => {
    const rows = cardsFromSetInfo(infos, 'Ghosts From the Past: The 2nd Haunting', '', 'gfp2');
    expect(rows.some((r) => r.number.toUpperCase().startsWith('GTP2'))).toBe(false);
  });

  it('tcgcsv lists GFP2 only (183 numbers), no GTP2', () => {
    const groups = (snapshot as unknown as { index: { id: number; name: string }[]; groups: Record<string, { printings: [number, { number: string }][] }> });
    const g = groups.index.find((x) => x.name === 'Ghosts From the Past: The 2nd Haunting');
    const nums = new Set(groups.groups[String(g!.id)].printings.map(([, p]) => p.number.toUpperCase()));
    expect([...nums].filter((n) => n.startsWith('GFP2'))).toHaveLength(183);
    expect([...nums].filter((n) => n.startsWith('GTP2'))).toHaveLength(0);
  });

  it('real extra rows with the set\'s own prefix are still added (Uria MZMU-EN074)', () => {
    const rows = cardsFromSetInfo([info('Uria, Lord of Searing Flames')], 'Maze of Muertos', 'MZMU', 'maze-of-muertos');
    expect(rows.map((r) => r.number)).toEqual(['MZMU-EN000', 'MZMU-EN074']);
  });
});

describe('vc18 GTP2 typo rows are dropped by one simple guard (no mark move, no keep cases)', () => {
  const row = (id: string, number: string, name: string, p: Partial<Card> = {}): Card => ({ id, number, name, rarity: 'Ghost Rare', price: null, owned: false, ...p });
  const gfp2 = (cards: Card[]): Collection => ({ id: 'gfp2', name: 'Ghosts From the Past: The 2nd Haunting', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'GFP2', cardsLoaded: true, cards });

  it('drops unowned typo rows that duplicate a real GFP2 row of the same card', () => {
    const col = gfp2([
      row('g:0', 'GFP2-EN176', 'Red-Eyes Black Dragon'), row('g:1', 'GTP2-EN176', 'Red-Eyes Black Dragon'),
      row('g:2', 'GFP2-EN177', 'Dark Magician Girl'), row('g:3', 'GTP2-EN177', 'Dark Magician Girl'),
    ]);
    expect(dropTypoPrefixRows(col).cards.map((c) => c.number)).toEqual(['GFP2-EN176', 'GFP2-EN177']);
  });

  it('drops a marked typo row without moving its mark onto the real row', () => {
    const col = gfp2([
      row('g:0', 'GFP2-EN176', 'Red-Eyes Black Dragon'),
      row('g:1', 'GTP2-EN176', 'Red-Eyes Black Dragon', { owned: true, ownedUpdatedAt: '2026-12-08T03:00:00.000Z', ownedPrinting: 'GTP2-EN176|ghost rare' }),
    ]);
    const out = dropTypoPrefixRows(col).cards;
    expect(out).toHaveLength(1);
    expect(out[0].number).toBe('GFP2-EN176');
    expect(out[0].owned).toBe(false);
    expect(out[0].ownedUpdatedAt).toBeUndefined();
  });

  it('drops the typo row even when both rows carry a mark or the typo row sits in a binder', () => {
    const col = gfp2([
      row('g:0', 'GFP2-EN176', 'Red-Eyes Black Dragon', { owned: true, ownedUpdatedAt: '2026-12-08T01:00:00.000Z' }),
      row('g:1', 'GTP2-EN176', 'Red-Eyes Black Dragon', { owned: true, ownedUpdatedAt: '2026-12-08T03:00:00.000Z' }),
      row('g:2', 'GFP2-EN179', 'Dark Armed Dragon'),
      row('g:3', 'GTP2-EN178', 'Dark Armed Dragon', { owned: true, page: 1, slot: 3 }),
    ]);
    const out = dropTypoPrefixRows(col).cards;
    expect(out.map((c) => c.number)).toEqual(['GFP2-EN176', 'GFP2-EN179']);
    expect(out[0].owned).toBe(true);
  });

  it('leaves a card alone when its only row has another prefix (Battle of Chaos Dark Magician 25TH-EN001)', () => {
    const col: Collection = { id: 'bach', name: 'Battle of Chaos', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'BACH', cards: [row('b:0', 'BACH-EN001', 'Albion'), row('b:1', '25TH-EN001', 'Dark Magician')] };
    expect(dropTypoPrefixRows(col)).toBe(col);
  });

  it('does not touch Uria\'s two MZMU rows', () => {
    const col: Collection = { id: 'maze-of-muertos', name: 'Maze of Muertos', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'MZMU', cards: [row('m:0', 'MZMU-EN000', 'Uria, Lord of Searing Flames'), row('m:1', 'MZMU-EN074', 'Uria, Lord of Searing Flames')] };
    expect(dropTypoPrefixRows(col)).toBe(col);
  });
});
