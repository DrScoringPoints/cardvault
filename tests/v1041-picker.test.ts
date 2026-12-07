import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalRarity } from '../src/lib/rarity';
import { pickerChoices, PICKER_HEAD_PX, pickerScrollDelta, pickerSetLabel, pickerSets } from '../src/lib/printing-picker';
import { setRowMatchesQuery } from '../src/lib/printing-search';
import { buildPriceIndex, type ReprintPriceSnapshot } from '../src/lib/tcgcsv';
import { isTcgPrinting, parsePrinting, type CardInfo } from '../src/lib/ygo';
import type { Card } from '../src/lib/types';

const idx = buildPriceIndex(JSON.parse(readFileSync('public/tcgcsv-prices.json', 'utf8')) as ReprintPriceSnapshot);
type Raw = { id: number; name: string; card_sets: Array<{ set_name: string; set_code: string; set_rarity: string; set_price?: string }> };
const raw = JSON.parse(readFileSync('tests/fixtures/ygoprodeck-picker-cards.json', 'utf8')) as Raw[];
const infoOf = (name: string): CardInfo => {
  const r = raw.find((c) => c.name === name)!;
  return { id: r.id, name: r.name, type: 'Monster', desc: '', imageUrl: '', tcgplayerPrice: null, fetchedAt: 'x', printings: r.card_sets.map(parsePrinting) };
};
const row = (name: string, number: string, rarity: string, extra: Partial<Card> = {}): Card => ({ id: name, name, number, rarity, price: null, owned: true, ...extra });
const codes = (hs: ReturnType<typeof pickerChoices>) => [...new Set(hs.map((h) => h.setCode))];
const setCodes = (ss: ReturnType<typeof pickerSets>) => ss.map((s) => s.setCode);

describe('the printing picker lists every printing of the card', () => {
  it('Blue-Eyes Abyss Dragon, owned as MAMA-EN056: RA01-EN016 (7 rarities), LDS2-EN015, MAMA-EN056, SDWD-EN007 are all there', () => {
    const hs = pickerChoices({ info: infoOf('Blue-Eyes Abyss Dragon'), card: row('Blue-Eyes Abyss Dragon', 'MAMA-EN056', 'Ultra Rare'), idx });
    expect(codes(hs)).toEqual(['LDS2-EN015', 'MAMA-EN056', 'RA01-EN016', 'SDWD-EN007']);
    expect(hs.filter((h) => h.setCode === 'RA01-EN016')).toHaveLength(7);
    // every RA01 row has a price: the Prismatic names match the snapshot
    for (const h of hs.filter((x) => x.setCode === 'RA01-EN016')) expect(h.price, h.rarity).toBeGreaterThan(0);
    expect(hs.filter((h) => h.setCode === 'RA01-EN016').map((h) => h.rarity)).toContain("Prismatic Collector's Rare");
  });

  it('typing RA01 narrows to that set instead of "No printings match"', () => {
    const hs = pickerChoices({ info: infoOf('Blue-Eyes Abyss Dragon'), card: row('Blue-Eyes Abyss Dragon', 'MAMA-EN056', 'Ultra Rare'), idx, query: 'RA01' });
    expect(codes(hs)).toEqual(['RA01-EN016']);
    expect(hs).toHaveLength(7);
    expect(pickerChoices({ info: infoOf('Blue-Eyes Abyss Dragon'), card: row('Blue-Eyes Abyss Dragon', 'MAMA-EN056', 'Ultra Rare'), idx, query: 'ultra' }).map((h) => h.setCode).sort()).toEqual(['MAMA-EN056', 'RA01-EN016']);
  });

  it('Galaxy-Eyes Afterglow Dragon: RA01-EN017, LDS2-EN052, MAMA-EN057', () => {
    const hs = pickerChoices({ info: infoOf('Galaxy-Eyes Afterglow Dragon'), card: row('Galaxy-Eyes Afterglow Dragon', 'MAMA-EN057', 'Ultra Rare'), idx });
    expect(codes(hs)).toEqual(['LDS2-EN052', 'MAMA-EN057', 'RA01-EN017']);
    expect(hs.filter((h) => h.setCode === 'RA01-EN017')).toHaveLength(7);
  });

  it('Ehther: RA04-EN018 (7 rarities, all priced) and SR01-EN000. Card data has no RA01 for Ehther: RA01-EN018 is Wynn the Wind Channeler', () => {
    const hs = pickerChoices({ info: infoOf('Ehther the Heavenly Monarch'), card: row('Ehther the Heavenly Monarch', 'SR01-EN000', 'Ultra Rare'), idx });
    expect(codes(hs)).toEqual(['RA04-EN018', 'SR01-EN000']);
    for (const h of hs.filter((x) => x.setCode === 'RA04-EN018')) expect(h.price, h.rarity).toBeGreaterThan(0);
  });

  it('is general: any card keeps every printing in its own card data, even with a stale or empty row', () => {
    for (const r of raw) {
      const info = infoOf(r.name);
      const hs = pickerChoices({ info, card: row(r.name, '', ''), idx });
      const tcg = info.printings.filter((p) => isTcgPrinting(p));
      for (const p of tcg) {
        expect(hs.some((h) => h.setCode === p.setCode && h.rarity === canonicalRarity(p.setCode, p.rarity)), `${r.name} ${p.setCode} ${p.rarity}`).toBe(true);
      }
      expect(hs.length).toBeGreaterThanOrEqual(tcg.length);
    }
  });

  it('adds a rarity that tcgcsv sells at the card\'s set number but the card data lacks', () => {
    const thin: CardInfo = { ...infoOf('Ehther the Heavenly Monarch'), printings: [parsePrinting({ set_name: 'Quarter Century Stampede', set_code: 'RA04-EN018', set_rarity: 'Ultra Rare' })] };
    const hs = pickerChoices({ info: thin, card: row('Ehther the Heavenly Monarch', 'RA04-EN018', 'Ultra Rare'), idx });
    expect(hs.map((h) => h.rarity).sort()).toEqual(["Platinum Secret Rare", "Prismatic Collector's Rare", 'Prismatic Ultimate Rare', 'Quarter Century Secret Rare', 'Secret Rare', 'Super Rare', 'Ultra Rare'].sort());
    expect(hs.every((h) => h.setName === 'Quarter Century Stampede')).toBe(true);
  });

  it('offline (no card data, no snapshot): still lists what the row already has, never an empty picker', () => {
    const card = row('Blue-Eyes Abyss Dragon', 'MAMA-EN056', 'Ultra Rare', { printings: [{ id: 'MAMA-EN056|ultra rare', label: 'Maximum Gold', number: 'MAMA-EN056', rarity: 'Ultra Rare', price: 1 }] });
    const hs = pickerChoices({ info: null, card, idx: null });
    expect(hs.map((h) => h.setCode)).toEqual(['MAMA-EN056']);
  });

  it('sorts by set code so related sets sit together, and one printing is never listed twice', () => {
    const info: CardInfo = { ...infoOf('Ehther the Heavenly Monarch'), printings: [
      parsePrinting({ set_name: 'B', set_code: 'RA04-EN018', set_rarity: 'Ultra Rare' }),
      parsePrinting({ set_name: 'A', set_code: 'RA01-EN018', set_rarity: 'Ultra Rare' }),
      parsePrinting({ set_name: 'A', set_code: 'RA01-EN018', set_rarity: 'Ultra Rare' }),
      parsePrinting({ set_name: 'C', set_code: 'RA02-EN018', set_rarity: 'Ultra Rare' }),
    ] };
    const hs = pickerChoices({ info, card: row('X', '', ''), idx: null });
    expect(hs.map((h) => h.setCode)).toEqual(['RA01-EN018', 'RA02-EN018', 'RA04-EN018']);
  });
});


describe('the picker is two levels: sets, then rarities', () => {
  const penguin = () => pickerSets({
    info: infoOf('Penguin Soldier'),
    card: row('Penguin Soldier', 'SDJ-022', 'Super Rare', { ownedPrinting: 'SDJ-022|super rare' }),
    idx,
  });

  it('Penguin Soldier: one row per set, Starter Deck: Joey (SDJ-022) marked and first, then the rest by set code', () => {
    const sets = penguin();
    expect(sets.length).toBeGreaterThanOrEqual(13);
    expect(sets[0]).toMatchObject({ setCode: 'SDJ-022', setName: 'Starter Deck: Joey', current: true });
    expect(sets[0].rarities).toHaveLength(1);
    expect(sets[0].rarities[0].rarity).toBe('Super Rare');
    expect(pickerSetLabel(sets[0])).toBe('SDJ-022 · Starter Deck: Joey · 1 rarity');
    // a one-rarity set is picked in one tap: the only choice is that rarity
    expect(sets[0].rarities).toHaveLength(1);
    // every other set is after it, in set-code order, and not marked current
    const rest = sets.slice(1);
    expect(rest.every((s) => !s.current)).toBe(true);
    expect(rest.map((s) => s.setCode)).toEqual([...rest].sort((a, b) => a.setCode.localeCompare(b.setCode, 'en', { numeric: true, sensitivity: 'base' })).map((s) => s.setCode));
    // lots of printings, collapsed: BP01 is one set with two rarities, not two top-level rows
    const bp = sets.find((s) => s.setCode === 'BP01-EN057')!;
    expect(bp.rarities.map((r) => r.rarity).sort()).toEqual(['Common', 'Starfoil Rare']);
    expect(pickerSetLabel(bp)).toBe('BP01-EN057 · Battle Pack: Epic Dawn · 2 rarities');
    expect(sets.some((s) => /PT/.test(s.setCode))).toBe(false);
    expect(sets.some((s) => s.setCode === 'OP17-EN013')).toBe(true);
  });

  it('typing joey or SDJ narrows straight to Starter Deck: Joey (set name words, not just the code)', () => {
    const card = row('Penguin Soldier', 'SDJ-022', 'Super Rare');
    const info = infoOf('Penguin Soldier');
    for (const q of ['joey', 'Joey', 'SDJ', 'sdj', 'starter deck joey']) {
      const sets = pickerSets({ info, card, idx, query: q });
      expect(setCodes(sets), q).toEqual(['SDJ-022']);
      expect(sets[0].setName).toBe('Starter Deck: Joey');
    }
    expect(setRowMatchesQuery('SDJ-022', 'Starter Deck: Joey', 'joey')).toBe(true);
    expect(setRowMatchesQuery('SDJ-022', 'Starter Deck: Joey', 'soldier')).toBe(false);
  });

  it('Blue-Eyes Abyss Dragon: owned MAMA set is first; RA01 is one row with 7 rarities, not 7 top-level rows', () => {
    const sets = pickerSets({ info: infoOf('Blue-Eyes Abyss Dragon'), card: row('Blue-Eyes Abyss Dragon', 'MAMA-EN056', 'Ultra Rare'), idx });
    expect(setCodes(sets)).toEqual(['MAMA-EN056', 'LDS2-EN015', 'RA01-EN016', 'SDWD-EN007']);
    expect(sets[0].current).toBe(true);
    expect(sets.find((s) => s.setCode === 'RA01-EN016')!.rarities).toHaveLength(7);
    expect(pickerSetLabel(sets.find((s) => s.setCode === 'RA01-EN016')!)).toMatch(/^RA01-EN016 · .+ · 7 rarities$/);
    // LDS2 and SDWD are one-tap (one rarity)
    expect(sets.find((s) => s.setCode === 'LDS2-EN015')!.rarities).toHaveLength(1);
    expect(sets.find((s) => s.setCode === 'SDWD-EN007')!.rarities).toHaveLength(1);
  });

  it('Galaxy-Eyes Afterglow Dragon and Ehther follow the same grouping', () => {
    const ge = pickerSets({ info: infoOf('Galaxy-Eyes Afterglow Dragon'), card: row('Galaxy-Eyes Afterglow Dragon', 'MAMA-EN057', 'Ultra Rare'), idx });
    expect(setCodes(ge)).toEqual(['MAMA-EN057', 'LDS2-EN052', 'RA01-EN017']);
    expect(ge.find((s) => s.setCode === 'RA01-EN017')!.rarities).toHaveLength(7);
    const eh = pickerSets({ info: infoOf('Ehther the Heavenly Monarch'), card: row('Ehther the Heavenly Monarch', 'SR01-EN000', 'Ultra Rare'), idx });
    expect(setCodes(eh)).toEqual(['SR01-EN000', 'RA04-EN018']);
    expect(eh[0].current).toBe(true);
    expect(eh.find((s) => s.setCode === 'RA04-EN018')!.rarities).toHaveLength(7);
    for (const r of eh.find((s) => s.setCode === 'RA04-EN018')!.rarities) expect(r.price, r.rarity).toBeGreaterThan(0);
  });

  it('typing RA01 still narrows to that set of Blue-Eyes, not "No printings match"', () => {
    const sets = pickerSets({ info: infoOf('Blue-Eyes Abyss Dragon'), card: row('Blue-Eyes Abyss Dragon', 'MAMA-EN056', 'Ultra Rare'), idx, query: 'RA01' });
    expect(setCodes(sets)).toEqual(['RA01-EN016']);
    expect(sets[0].rarities).toHaveLength(7);
  });
});

describe('picker scroll on open', () => {
  const base = { panelTop: 300, panelBottom: 700, viewportH: 640, headerH: 172 };
  it('does nothing when the row and the search box are already in view', () => {
    expect(pickerScrollDelta({ ...base, rowTop: 250, panelTop: 300, panelBottom: 450 })).toBe(0);
  });
  it('scrolls down just enough to show the search box above the bottom (keyboard) edge', () => {
    expect(pickerScrollDelta({ ...base, rowTop: 480, panelTop: 540, panelBottom: 900 })).toBe(540 + PICKER_HEAD_PX + 8 - 640);
  });
  it('never pushes the row under the sticky header', () => {
    expect(pickerScrollDelta({ ...base, rowTop: 200, panelTop: 260, panelBottom: 900, viewportH: 300 })).toBe(200 - (172 + 8));
  });
  it('brings a row hidden under the header back into view', () => {
    expect(pickerScrollDelta({ ...base, rowTop: 100, panelTop: 160, panelBottom: 300 })).toBe(100 - 180);
  });
});

describe('non-English region codes', () => {
  const p = (setCode: string, setName = 'Set') => ({ setName, setCode, rarity: 'Common', price: null as number | null });
  it('treats -PT codes as non-English, same as JP / KR / TC / SC', () => {
    expect(isTcgPrinting(p('OP17-PT013', 'OTS Tournament Pack 17 (POR)'))).toBe(false);
    expect(isTcgPrinting(p('OP17-EN013', 'OTS Tournament Pack 17'))).toBe(true);
    expect(isTcgPrinting(p('SDJ-022', 'Starter Deck: Joey'))).toBe(true);
    expect(isTcgPrinting(p('LOB-JP001'))).toBe(false);
    // A set name in the TCG list still does not make a Portuguese number a TCG printing.
    expect(isTcgPrinting(p('OP17-PT013', 'ots tournament pack 17 (por)'), new Set(['ots tournament pack 17 (por)']))).toBe(false);
  });
});
