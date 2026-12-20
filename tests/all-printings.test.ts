import { describe, expect, it } from 'vitest';
import type { Collection } from '../src/lib/types';
import { mergeAllPrintings, printingKey } from '../src/lib/all-printings';
import { money } from '../src/lib/stats';

const api = [
  { setName: 'Legend of Blue Eyes White Dragon', setCode: 'LOB-001', rarity: 'Ultra Rare', price: 12.5 },
  { setName: 'Starter Deck: Yugi', setCode: 'SDY-001', rarity: 'Ultra Rare', price: 3 },
  { setName: 'Battles of Legend', setCode: 'BLMM-EN001', rarity: 'Secret Rare', price: 0 },
  { setName: 'Legend of Blue Eyes White Dragon', setCode: 'LOB-001', rarity: 'Ultra Rare', price: 12.5 },
];
const cols: Collection[] = [
  { id: 'lob', name: 'Legend of Blue Eyes White Dragon', kind: 'set', source: 't', setCode: 'LOB', cards: [
    { id: 'a', number: 'LOB-EN001', name: 'Dark Magician', rarity: 'Ultra Rare', price: 11, owned: true },
  ] },
  { id: 'blmm', name: 'Battles of Legend', kind: 'set', source: 't', setCode: 'BLMM', cards: [
    { id: 'b', number: 'BLMM-EN001', name: 'Dark Magician', rarity: 'Secret Rare', price: 4.25, owned: false },
    { id: 'c', number: 'BLMM-EN099', name: 'Dark Magician', rarity: 'Starlight Rare', price: null, owned: false },
  ] },
];

describe('vc51 All Printings & Set Prices', () => {
  it('vc58: LOB-EN001 is the separate 25th Anniversary printing, while other -EN codes still match their plain code', () => {
    expect(printingKey('LOB-001', 'Ultra Rare')).not.toBe(printingKey('LOB-EN001', 'Ultra Rare'));
    expect(printingKey('SDY-001', 'Ultra Rare')).toBe(printingKey('SDY-EN001', 'Ultra Rare'));
  });
  it('merges API card_sets with local rows, dedupes, and keeps each set code + rarity with its own price', () => {
    const rows = mergeAllPrintings('Dark Magician', api, cols);
    expect(rows.map((r) => [r.setCode, r.rarity, r.price])).toEqual([
      ['BLMM-EN001', 'Secret Rare', 4.25],
      ['BLMM-EN099', 'Starlight Rare', null],
      ['LOB-001', 'Ultra Rare', 12.5],
      ['LOB-EN001', 'Ultra Rare', 11],
      ['SDY-001', 'Ultra Rare', 3],
    ]);
    // The LOB row has no saved family mark and number LOB-EN001, so it is owned as the 25th Anniversary printing.
    expect(rows.find((r) => r.setCode === 'LOB-EN001')?.owned).toBe(true);
    expect(rows.find((r) => r.setCode === 'LOB-001')?.owned).toBe(false);
    expect(rows.find((r) => r.setCode === 'BLMM-EN001')?.owned).toBe(false);
  });
  it('puts the currently viewed printing first', () => {
    const rows = mergeAllPrintings('dark magician', api, cols, 'SDY-EN001');
    expect(rows[0].setCode).toBe('SDY-001');
    expect(rows[0].current).toBe(true);
  });
  it('formats unpriced printings as —', () => {
    const rows = mergeAllPrintings('Dark Magician', api, cols);
    expect(money(rows.find((r) => r.setCode === 'BLMM-EN099')!.price)).toBe('—');
    expect(money(rows.find((r) => r.setCode === 'SDY-001')!.price)).toBe('$3.00');
  });
});

describe('vc51 every rarity and art variant gets its own tile', () => {
  const multi = [
    { setName: 'Quarter Century Stampede', setCode: 'RA04-EN025', rarity: 'Ultra Rare', price: 1.2 },
    { setName: 'Quarter Century Stampede', setCode: 'RA04-EN025', rarity: 'Secret Rare', price: 2.4 },
    { setName: 'Quarter Century Stampede', setCode: 'RA04-EN025', rarity: "Prismatic Collector's Rare", price: 6 },
    { setName: 'Quarter Century Stampede', setCode: 'RA04-EN025', rarity: 'Quarter Century Secret Rare', price: 30 },
    { setName: 'Quarter Century Stampede', setCode: 'RA04-EN025', rarity: 'Ultra Rare (Extended Art)', price: 3.5 },
    { setName: 'Quarter Century Stampede', setCode: 'RA04-EN025', rarity: 'Secret Rare (Alternate Art)', price: 4.75 },
    { setName: 'Quarter Century Stampede', setCode: 'RA04-EN025', rarity: 'Ultra Rare', price: 1.2 },
  ];
  it('keeps each rarity and extended/alt art of the same set code as its own row with its own price', () => {
    const rows = mergeAllPrintings('Ash Blossom & Joyous Spring', multi, []);
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => [r.rarity, r.price])).toEqual(expect.arrayContaining([
      ['Ultra Rare', 1.2], ['Secret Rare', 2.4], ["Prismatic Collector's Rare", 6], ['Quarter Century Secret Rare', 30],
      ['Ultra Rare (Extended Art)', 3.5], ['Secret Rare (Alternate Art)', 4.75],
    ]));
  });
  it('labels extended art and alt art clearly and gives short tile rarities', async () => {
    const { artVariantLabel, shortRarityLabel, pageCount } = await import('../src/lib/card-page-view');
    expect(artVariantLabel('Ultra Rare (Extended Art)')).toBe('Extended Art');
    expect(artVariantLabel('Secret Rare (Alternate Art)')).toBe('Alt Art');
    expect(artVariantLabel('Rare (Purple Alternate Art)')).toBe('Purple Alt Art');
    expect(artVariantLabel('Ultra Rare')).toBe('');
    expect(shortRarityLabel('Quarter Century Secret Rare')).toBe('QCR');
    expect(shortRarityLabel('Duel Terminal Normal Parallel Rare')).toBe('DT NPR');
    expect(shortRarityLabel('Duel Terminal Parallel Rare')).toBe('DT PR');
    expect(shortRarityLabel('Ultra Rare (Extended Art)')).toBe('UR');
    expect(pageCount(59)).toBe(3);
    expect(pageCount(25)).toBe(1);
  });
  it('builds full stats chips including Link rating', async () => {
    const { cardStatChips } = await import('../src/lib/card-page-view');
    expect(cardStatChips({ type: 'Normal Monster', race: 'Spellcaster', attribute: 'DARK', level: 7, atk: 2500, def: 2100, frameType: 'normal' }).map((c) => c.label))
      .toEqual(['Attribute', 'Level', 'Type', 'Race', 'ATK', 'DEF']);
    expect(cardStatChips({ type: 'Link Monster', race: 'Cyberse', attribute: 'DARK', level: 0, atk: 2300, linkval: 3, frameType: 'link' }).find((c) => c.label === 'Link')?.value).toBe('3');
  });
});
