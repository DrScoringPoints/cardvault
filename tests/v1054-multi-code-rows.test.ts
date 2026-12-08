import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attachSetCards, cardsFromSetInfo } from '../src/lib/catalog';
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
