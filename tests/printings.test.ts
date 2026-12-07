import { describe, expect, it } from 'vitest';
import { applyCatalog, attachSetCards, classifySet } from '../src/lib/catalog';
import { parseBackup } from '../src/lib/backup';
import { compactForSync, mergeCards, syncFingerprint } from '../src/lib/sync';
import { computeStats, setListNeedsReload, tileProgress } from '../src/lib/stats';
import { emptyData, type AppData, type Card, type CardPrinting, type Collection } from '../src/lib/types';
import {
  applyFamilyPrintings,
  familyForCollection,
  formatSetNumber,
  isAbsorbedAlias,
  numberMatchesSpec,
  parseSetNumber,
} from '../src/lib/reprint-editions';
import {
  completionCost,
  defaultPrintingId,
  formatCardPrice,
  formatCostToComplete,
  missingFirstEditionPrice,
  ownedPrintingOf,
  priceFor,
  rarityFor,
  sortByPriceAsc,
  stripPrintings,
  usesNamePrintings,
} from '../src/lib/printings';
import { findTcgcsvGroup, pickFirstEditionMarket, pickUnlimitedMarket } from '../src/lib/tcgcsv';

const card = (p: Partial<Card> & Pick<Card, 'id' | 'name'>): Card =>
  ({ number: p.number ?? '', rarity: p.rarity ?? '', price: p.price ?? null, owned: p.owned ?? false, ...p });

const pr = (id: string, price: number | null, extra: Partial<CardPrinting> = {}): CardPrinting =>
  ({ id, label: id, number: id, rarity: 'Rare', price, ...extra });

describe('parseSetNumber', () => {
  it('splits NA, EN and European codes without mixing MRL-E extras into NA suffixes', () => {
    expect(parseSetNumber('PSV-000')).toEqual({ code: 'PSV', region: '', suffix: 0 });
    expect(parseSetNumber('PSV-EN104')).toEqual({ code: 'PSV', region: 'EN', suffix: 104 });
    expect(parseSetNumber('MRL-039')).toEqual({ code: 'MRL', region: '', suffix: 39 });
    expect(parseSetNumber('MRL-E104')).toEqual({ code: 'MRL', region: 'E', suffix: 104 });
    expect(parseSetNumber('SRL-EN039')).toEqual({ code: 'SRL', region: 'EN', suffix: 39 });
    expect(numberMatchesSpec('MRL-039', { code: 'MRL', region: '' })).toBe(true);
    expect(numberMatchesSpec('MRL-E104', { code: 'MRL', region: '' })).toBe(false);
    expect(numberMatchesSpec('SRL-EN039', { code: 'SRL', region: 'EN' })).toBe(true);
    expect(formatSetNumber('SRL', 'EN', 39)).toBe('SRL-EN039');
  });
});

describe('reprint families', () => {
  it('puts Magic Ruler on the Spell Ruler tile with three printings', () => {
    const family = familyForCollection({ name: 'Magic Ruler', setCode: 'MRL' });
    expect(family?.tileName).toBe('Spell Ruler');
    expect(family?.printings.map((p) => p.id)).toEqual(['mrl', 'srl', 'srl-25th']);
    expect(family?.printings.map((p) => p.label)).toEqual(['Magic Ruler', 'Spell Ruler', '25th Anniversary']);
    expect(isAbsorbedAlias('Magic Ruler', 'MRL')).toBe(true);
    expect(isAbsorbedAlias('Spell Ruler', 'SRL')).toBe(false);
    expect(classifySet({ name: 'Magic Ruler', code: 'MRL', count: 235, tcgDate: '2002-09-16' })).toBeNull();
    expect(classifySet({ name: "Pharaoh's Servant (25th Anniversary Edition)", code: 'PSV', count: 1, tcgDate: '2023-04-20' })).toBeNull();
    expect(classifySet({ name: "Pharaoh's Servant", code: 'PSV', count: 315, tcgDate: '2002-10-20' })).toBe('main');
  });
});

describe('owned printing defaults', () => {
  const psv = familyForCollection({ name: "Pharaoh's Servant", setCode: 'PSV' })!;
  const srl = familyForCollection({ name: 'Spell Ruler', setCode: 'SRL' })!;

  it('infers Magic Ruler, Spell Ruler, 25th and original from the card number', () => {
    expect(defaultPrintingId(card({ id: '1', name: 'Duo', number: 'MRL-039', owned: true }), srl)).toBe('mrl');
    expect(defaultPrintingId(card({ id: '1', name: 'Duo', number: 'SRL-039', owned: true }), srl)).toBe('srl');
    expect(defaultPrintingId(card({ id: '1', name: 'Duo', number: 'SRL-EN039', owned: true }), srl)).toBe('srl-25th');
    expect(defaultPrintingId(card({ id: '1', name: 'Jinzo', number: 'PSV-000', owned: true }), psv)).toBe('psv');
    expect(defaultPrintingId(card({ id: '1', name: 'Jinzo', number: 'PSV-EN000', owned: true }), psv)).toBe('psv-25th');
  });

  it('defaults an existing tick with no field and a NA number to the oldest printing', () => {
    const c = card({ id: '1', name: 'Jinzo', number: 'PSV-000', owned: true });
    expect(c.ownedPrinting).toBeUndefined();
    expect(ownedPrintingOf(c, { name: "Pharaoh's Servant", setCode: 'PSV' })).toBe('psv');
  });

  it('matches an A-Z sheet number to that YGO printing, not some other set', () => {
    const c = card({
      id: '1', name: 'Ehther the Heavenly Monarch', number: 'SR01-EN000', rarity: 'Ultra Rare', owned: true,
      printings: [
        pr('LCKC-EN084|secret rare', 12, { number: 'LCKC-EN084', rarity: 'Secret Rare', label: 'Legendary Collection Kaiba Mega Pack' }),
        pr('SR01-EN000|ultra rare', 0.17, { number: 'SR01-EN000', rarity: 'Ultra Rare', label: 'Emperor of Darkness Structure Deck' }),
      ],
    });
    expect(defaultPrintingId(c)).toBe('SR01-EN000|ultra rare');
  });
});

describe('prices and cost-to-complete range', () => {
  const jinzoPrintings = [pr('psv', 56.77, { label: 'Original', number: 'PSV-000', rarity: 'Secret Rare' }), pr('psv-25th', 17.62, { label: '25th Anniversary', number: 'PSV-EN000', rarity: 'Secret Rare' })];

  it('uses only the owned printing price and does not fall back to the other one', () => {
    const owned25 = card({ id: '1', name: 'Jinzo', number: 'PSV-000', owned: true, ownedPrinting: 'psv-25th', printings: jinzoPrintings, price: 79.03 });
    expect(priceFor(owned25)).toBe(17.62);
    expect(rarityFor(owned25)).toBe('Secret Rare');
    const missing = card({ id: '1', name: 'Jinzo', number: 'PSV-000', owned: true, ownedPrinting: 'psv-25th', printings: [pr('psv', 56.77), pr('psv-25th', null)], price: 79.03 });
    expect(priceFor(missing)).toBeNull();
  });

  it('sums a low-to-high range for missing cards and ignores priceless printings', () => {
    const cards = [
      card({ id: '1', name: 'Jinzo', owned: false, printings: jinzoPrintings }),
      card({ id: '2', name: 'Buster Blader', owned: false, printings: [pr('psv', 13.87), pr('psv-25th', 11.56)] }),
      card({ id: '3', name: 'Imperial Order', owned: true, ownedPrinting: 'psv', printings: [pr('psv', 1.45), pr('psv-25th', 1.22)] }),
      card({ id: '4', name: 'No Price', owned: false, printings: [pr('psv', null), pr('psv-25th', null)] }),
    ];
    const cc = completionCost(cards);
    expect(cc.low).toBeCloseTo(17.62 + 11.56);
    expect(cc.high).toBeCloseTo(56.77 + 13.87);
    expect(cc.ranged).toBe(true);
    expect(cc.missing).toBe(1);
    const text = formatCostToComplete(cc);
    expect(text.text).toBe('$29.18 to $70.64 to complete');
    expect(text.note).toBe('1 card with no price not included');
  });

  it('keeps a single number when a set or view has only one priced printing per card', () => {
    const cards = [
      card({ id: '1', name: 'Cyberse Wizard', owned: false, price: 0.16 }),
      card({ id: '2', name: 'Linkuriboh', owned: false, price: 1.1, printings: [pr('cotd', 1.1)] }),
    ];
    const cc = completionCost(cards);
    expect(cc.ranged).toBe(false);
    expect(cc.low).toBeCloseTo(1.26);
    expect(cc.high).toBeCloseTo(1.26);
    expect(formatCostToComplete(cc).text).toBe('$1.26 to complete');
    expect(formatCostToComplete(cc).note).toBeUndefined();
  });

  it('uses the cheapest and priciest YGO printings for an A-Z style name collection', () => {
    const cards = [
      card({
        id: '1', name: 'Blue-Eyes Abyss Dragon', owned: false, price: 0.29,
        printings: [
          pr('MAMA-EN056|ultra rare', 0.29, { label: 'Magnificent Mavens', number: 'MAMA-EN056' }),
          pr('LDS2-EN015|secret rare', 27.36, { label: 'Legendary Duelists: Season 2', number: 'LDS2-EN015', rarity: 'Secret Rare' }),
          pr('MISSING-EN001|common', null, { label: 'Unknown', number: 'MISSING-EN001', rarity: 'Common' }),
        ],
      }),
    ];
    const cc = completionCost(cards);
    expect(cc.low).toBeCloseTo(0.29);
    expect(cc.high).toBeCloseTo(27.36);
    expect(cc.missing).toBe(0);
    expect(formatCostToComplete(cc).text).toBe('$0.29 to $27.36 to complete');
    const stats = computeStats(cards);
    expect(stats.cost).toBeCloseTo(0.29);
    expect(stats.costHigh).toBeCloseTo(27.36);
    expect(stats.costRanged).toBe(true);
  });

  it('shows the range on a reprint-set tile and a single figure on a one-printing set', () => {
    const psv: Collection = {
      id: 'psv', name: "Pharaoh's Servant", kind: 'set', source: 'YGOPRODeck', origin: 'catalog', officialCount: 1, cardsLoaded: true,
      cards: [card({ id: '1', name: 'Jinzo', owned: false, printings: jinzoPrintings })],
    };
    expect(tileProgress(psv).status).toContain('$17.62 to $56.77 to finish');
    const cotd: Collection = {
      id: 'cotd', name: 'Code of the Duelist', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', officialCount: 1, cardsLoaded: true,
      cards: [card({ id: '1', name: 'Cyberse Wizard', owned: false, price: 0.16 })],
    };
    expect(tileProgress(cotd).status).toBe('$0.16 to finish');
  });
});

describe('sortByPriceAsc', () => {
  it('lists cheapest first and leaves priceless printings at the end', () => {
    const rows = sortByPriceAsc([pr('a', 12), pr('b', null), pr('c', 0.5), pr('d', 0)]);
    expect(rows.map((r) => r.id)).toEqual(['c', 'a', 'b', 'd']);
  });
});

describe('applyFamilyPrintings and tcgcsv filters', () => {
  it('attaches three Spell Ruler family printings', () => {
    const family = familyForCollection({ name: 'Spell Ruler' })!;
    const mrl = new Map([[39, [{ number: 'MRL-039', rarity: 'Ultra Rare', price: 17.81 }]]]);
    const srl = new Map([[39, [{ number: 'SRL-039', rarity: 'Ultra Rare', price: 16.56 }]]]);
    const ann = new Map([[39, [{ number: 'SRL-EN039', rarity: 'Ultra Rare', price: 12.61 }]]]);
    const [duo] = applyFamilyPrintings([card({ id: '1', name: 'Delinquent Duo', number: 'SRL-039', rarity: 'Ultra Rare' })], family, new Map([['mrl', mrl], ['srl', srl], ['srl-25th', ann]]));
    expect(duo.printings?.map((p) => p.id)).toEqual(['mrl', 'srl', 'srl-25th']);
    expect(duo.printings?.map((p) => p.price)).toEqual([17.81, 16.56, 12.61]);
  });

  it('prefers Unlimited market over 1st Edition', () => {
    expect(pickUnlimitedMarket([
      { productId: 1, marketPrice: 675.83, subTypeName: '1st Edition' },
      { productId: 1, marketPrice: 56.77, subTypeName: 'Unlimited' },
    ])).toBe(56.77);
  });
});

describe('catalog, attach, sync and backup', () => {
  it('builds one Spell Ruler tile, uses the TCG count, and absorbs Magic Ruler ticks', () => {
    const sets = [
      { name: 'Magic Ruler', code: 'MRL', count: 235, tcgDate: '2002-09-16' },
      { name: 'Spell Ruler', code: 'SRL', count: 208, tcgDate: '2004-12-01' },
      { name: 'Spell Ruler (25th Anniversary Edition)', code: 'SRL', count: 14, tcgDate: '2023-07-27' },
      { name: "Pharaoh's Servant", code: 'PSV', count: 315, tcgDate: '2002-10-20' },
    ];
    const res = applyCatalog(emptyData(), sets, { badgeNew: false, previousCodes: [] });
    const names = res.data.collections.map((c) => c.name);
    expect(names.filter((n) => n === 'Spell Ruler' || n === 'Magic Ruler')).toEqual(['Spell Ruler']);
    expect(res.data.collections.find((c) => c.name === 'Spell Ruler')?.officialCount).toBe(104);
    expect(res.data.collections.find((c) => c.name === "Pharaoh's Servant")?.officialCount).toBe(105);
    expect(res.data.collections.some((c) => c.name.includes('25th'))).toBe(false);

    const withTicks: AppData = {
      ...emptyData(),
      collections: [{
        id: 'magic-ruler', name: 'Magic Ruler', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', setCode: 'MRL',
        cards: [card({ id: 'm:0', name: 'Delinquent Duo', number: 'MRL-039', owned: true, ownedUpdatedAt: '2026-12-01T00:00:00.000Z' })],
      }],
    };
    const merged = applyCatalog(withTicks, sets, { badgeNew: false, previousCodes: [] });
    const srl = merged.data.collections.find((c) => c.name === 'Spell Ruler')!;
    expect(merged.data.collections.some((c) => c.name === 'Magic Ruler')).toBe(false);
    expect(srl.setCode).toBe('SRL');
    expect(srl.cards.some((c) => c.name === 'Delinquent Duo' && c.owned)).toBe(true);
  });

  it('keeps ticks across a rarity mismatch by number suffix and preserves ownedPrinting', () => {
    const col: Collection = {
      id: 'psv', name: "Pharaoh's Servant", kind: 'set', source: 'YGOPRODeck', origin: 'catalog',
      cards: [card({ id: 'old', name: 'Numinous Healer', number: 'PSV-037', rarity: 'Short Print', owned: true, ownedPrinting: 'psv', ownedUpdatedAt: '2026-12-06T00:00:00.000Z' })],
    };
    const next = attachSetCards(col, [card({ id: 'new', name: 'Numinous Healer', number: 'PSV-EN037', rarity: 'Common', owned: false })]);
    expect(next.cards[0].owned).toBe(true);
    expect(next.cards[0].ownedPrinting).toBe('psv');
    expect(next.cards[0].number).toBe('PSV-EN037');
  });

  it('does not keep refetching a family set once the TCG checklist is loaded', () => {
    const col: Collection = {
      id: 'psv', name: "Pharaoh's Servant", kind: 'set', source: 'YGOPRODeck', origin: 'catalog',
      officialCount: 315, cardsLoaded: true,
      cards: Array.from({ length: 105 }, (_, i) => card({ id: `p:${i}`, name: `C${i}`, number: `PSV-${String(i).padStart(3, '0')}` })),
    };
    expect(setListNeedsReload(col)).toBe(false);
  });

  it('round-trips ownedPrinting in a backup and maps a leftover ownedEdition', () => {
    const data: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
      collections: [{
        id: 'psv', name: "Pharaoh's Servant", kind: 'set', source: 'x',
        cards: [card({ id: '1', name: 'Jinzo', number: 'PSV-000', owned: true, ownedPrinting: 'psv-25th', printings: [pr('psv', 56.77)] })],
      }],
    };
    const parsed = parseBackup(JSON.parse(JSON.stringify(data)));
    expect(parsed.collections[0].cards[0].ownedPrinting).toBe('psv-25th');
    expect(parsed.collections[0].cards[0].printings?.[0].price).toBe(56.77);
    const slim = stripPrintings(parsed);
    expect(slim.collections[0].cards[0].ownedPrinting).toBe('psv-25th');
    expect(slim.collections[0].cards[0].printings).toBeUndefined();
    const legacy = parseBackup({
      version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
      collections: [{ id: 'psv', name: "Pharaoh's Servant", kind: 'set', source: 'x', cards: [{ id: '1', name: 'Jinzo', number: 'PSV-000', rarity: '', price: null, owned: true, ownedEdition: '25th' }] }],
    });
    expect(legacy.collections[0].cards[0].ownedPrinting).toBe('25th');
  });

  it('takes ownedPrinting from the winning tick and keeps it in compact sync', () => {
    const older = card({ id: 'a:0', name: 'Jinzo', number: 'PSV-000', owned: true, ownedPrinting: 'psv', ownedUpdatedAt: '2026-12-01T00:00:00.000Z' });
    const newer = card({ id: 'a:0', name: 'Jinzo', number: 'PSV-000', owned: true, ownedPrinting: 'psv-25th', ownedUpdatedAt: '2026-12-06T00:00:00.000Z', printings: [pr('psv-25th', 17.62)] });
    const merged = mergeCards([older], [newer]);
    expect(merged[0].ownedPrinting).toBe('psv-25th');
    const data: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
      collections: [{ id: 'psv', name: "Pharaoh's Servant", kind: 'set', source: 'YGOPRODeck', origin: 'catalog', officialCount: 105, cards: [newer] }],
    };
    const compact = compactForSync(data);
    expect(compact.collections[0].cards[0].ownedPrinting).toBe('psv-25th');
    expect(compact.collections[0].cards[0].printings).toBeUndefined();
    const other = { ...data, collections: [{ ...data.collections[0], cards: [{ ...newer, ownedPrinting: 'psv', printings: undefined }] }] };
    expect(syncFingerprint(data)).not.toBe(syncFingerprint(other));
  });

  it('treats binders and custom lists as name-based printing collections', () => {
    expect(usesNamePrintings({ id: 'az', name: 'Special Binder (A-Z)', kind: 'binder', source: 'sheet', cards: [] })).toBe(true);
    expect(usesNamePrintings({ id: 'c', name: 'My Picks', kind: 'custom', source: 'Custom', origin: 'custom', cards: [] })).toBe(true);
    expect(usesNamePrintings({ id: 'psv', name: "Pharaoh's Servant", kind: 'set', source: 'YGOPRODeck', cards: [] })).toBe(false);
  });
});

describe('reprint price snapshot', () => {
  it('covers every family group, uses Unlimited prices, and excludes European MRL-E numbers', async () => {
    const { readFileSync } = await import('node:fs');
    const snap = JSON.parse(readFileSync(new URL('../public/tcgcsv-prices.json', import.meta.url), 'utf8'));
    expect(snap.source).toMatch(/Unlimited/);
    expect(snap.fetchedAt).toMatch(/^\d{4}-/);
    const { REPRINT_FAMILIES } = await import('../src/lib/reprint-editions');
    for (const f of REPRINT_FAMILIES) {
      for (const p of f.printings) {
        const g = snap.groups[String(p.tcgcsvGroupId)];
        expect(g, `${f.tileName} ${p.label}`).toBeTruthy();
        expect(g.printings.length).toBe(f.tcgCount);
        expect(g.printings.filter(([, r]: [number, { price: number | null }]) => r.price != null && r.price > 0).length).toBe(f.tcgCount);
      }
    }
    const mrl = snap.groups['249'].printings as Array<[number, { number: string }]>;
    expect(mrl.some(([, r]) => r.number.startsWith('MRL-E'))).toBe(false);
    expect(mrl.some(([, r]) => r.number === 'MRL-039')).toBe(true);
    const jinzo = (snap.groups['23054'].printings as Array<[number, { number: string; price: number }]>)
      .find(([, r]) => r.number === 'PSV-EN000');
    expect(jinzo?.[1].price).toBeGreaterThan(0);
  });

  it('looks up Code of the Duelist by name or code and has priced 1st Edition rows', async () => {
    const { readFileSync } = await import('node:fs');
    const snap = JSON.parse(readFileSync(new URL('../public/tcgcsv-prices.json', import.meta.url), 'utf8'));
    const byName = findTcgcsvGroup(snap, 'Code of the Duelist');
    const byCode = findTcgcsvGroup(snap, undefined, 'COTD');
    const byNumber = findTcgcsvGroup(snap, undefined, 'COTD-EN001');
    expect(byName?.id).toBe(1989);
    expect(byCode?.id).toBe(1989);
    expect(byNumber?.id).toBe(1989);
    const rows = snap.groups['1989'].printings as Array<[number, { number: string; price: number | null; price1st: number | null }]>;
    expect(rows.length).toBeGreaterThanOrEqual(100);
    const wizard = rows.find(([, r]) => r.number === 'COTD-EN001');
    expect(wizard?.[1].price).toBeGreaterThan(0);
    expect(wizard?.[1].price1st).toBeGreaterThan(0);
    expect(rows.filter(([, r]) => r.price1st != null && r.price1st > 0).length).toBeGreaterThan(0);
    const jinzo1st = (snap.groups['259'].printings as Array<[number, { number: string; price1st: number | null }]>)
      .find(([, r]) => r.number === 'PSV-000');
    expect(jinzo1st?.[1].price1st).toBeGreaterThan(0);
  });
});

describe('1st Edition marks and cost range', () => {
  it('uses a 1st Edition price for an owned card and falls back to Unlimited with a flag when none is listed', () => {
    const priced = card({
      id: '1', name: 'Cyberse Wizard', number: 'COTD-EN001', owned: true, ownedEdition: '1st',
      printings: [pr('cotd', 0.16, { number: 'COTD-EN001', price1st: 2.4 })],
    });
    expect(priceFor(priced)).toBe(2.4);
    const missing = card({
      id: '1', name: 'Cyberse Wizard', number: 'COTD-EN001', owned: true, ownedEdition: '1st', price: 0.16,
      printings: [pr('cotd', 0.16, { number: 'COTD-EN001', price1st: null })],
    });
    expect(priceFor(missing)).toBe(0.16);
    expect(missingFirstEditionPrice(missing)).toBe(true);
    expect(formatCardPrice(missing)).toBe('—');
    const stats = computeStats([missing]);
    expect(stats.ownedValue).toBeCloseTo(0.16);
    expect(stats.ownedFirstFallback).toBe(1);
  });

  it('keeps the low end on cheapest Unlimited and puts 1st Edition only on the high end', () => {
    const cards = [
      card({
        id: '1', name: 'Cyberse Wizard', owned: false, price: 0.16,
        printings: [pr('cotd', 0.16, { number: 'COTD-EN001', price1st: 2.4 })],
      }),
      card({
        id: '2', name: 'Jinzo', owned: false,
        printings: [pr('psv', 56.77, { price1st: 675.83 }), pr('psv-25th', 17.62)],
      }),
    ];
    const cc = completionCost(cards);
    expect(cc.low).toBeCloseTo(0.16 + 17.62);
    expect(cc.high).toBeCloseTo(2.4 + 675.83);
    expect(cc.ranged).toBe(true);
    expect(cc.includesFirstEdition).toBe(true);
    const text = formatCostToComplete(cc);
    expect(text.text).toBe('$17.78 to $678.23 to complete');
    expect(text.note).toBe('high end includes 1st Edition');
  });

  it('shows a range on a single-printing set when a 1st Edition price exists', () => {
    const colCards = [card({
      id: '1', name: 'Cyberse Wizard', owned: false,
      printings: [pr('cotd', 0.16, { number: 'COTD-EN001', rarity: 'Super Rare', price1st: 2.4 })],
    })];
    const cc = completionCost(colCards);
    expect(cc.low).toBeCloseTo(0.16);
    expect(cc.high).toBeCloseTo(2.4);
    expect(cc.ranged).toBe(true);
    expect(cc.includesFirstEdition).toBe(true);
    const tile: Collection = {
      id: 'cotd', name: 'Code of the Duelist', kind: 'set', source: 'YGOPRODeck', origin: 'catalog',
      officialCount: 1, cardsLoaded: true, cards: colCards,
    };
    expect(tileProgress(tile).status).toContain('$0.16 to $2.40 to finish');
    expect(tileProgress(tile).status).toContain('high end includes 1st Edition');
  });

  it('round-trips ownedEdition in backup and last-write-wins merge', () => {
    const data: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
      collections: [{
        id: 'cotd', name: 'Code of the Duelist', kind: 'set', source: 'x',
        cards: [card({ id: '1', name: 'Cyberse Wizard', number: 'COTD-EN001', owned: true, ownedEdition: '1st' })],
      }],
    };
    const parsed = parseBackup(JSON.parse(JSON.stringify(data)));
    expect(parsed.collections[0].cards[0].ownedEdition).toBe('1st');
    const older = card({ id: 'a:0', name: 'Cyberse Wizard', number: 'COTD-EN001', owned: true, ownedEdition: 'unl', ownedUpdatedAt: '2026-12-01T00:00:00.000Z' });
    const newer = card({ id: 'a:0', name: 'Cyberse Wizard', number: 'COTD-EN001', owned: true, ownedEdition: '1st', ownedUpdatedAt: '2026-12-06T00:00:00.000Z' });
    expect(mergeCards([older], [newer])[0].ownedEdition).toBe('1st');
    const compact = compactForSync({ version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z', collections: [{ id: 'c', name: 'Code of the Duelist', kind: 'set', source: 'YGOPRODeck', origin: 'catalog', officialCount: 100, cards: [newer] }] });
    expect(compact.collections[0].cards[0].ownedEdition).toBe('1st');
    expect(syncFingerprint(data)).not.toBe(syncFingerprint({ ...data, collections: [{ ...data.collections[0], cards: [{ ...data.collections[0].cards[0], ownedEdition: 'unl' }] }] }));
  });
});

describe('tcgcsv edition pickers', () => {
  it('reads 1st Edition only from a 1st Edition subtype and never invents a price', () => {
    expect(pickFirstEditionMarket([
      { productId: 1, marketPrice: 56.77, subTypeName: 'Unlimited' },
      { productId: 1, marketPrice: 675.83, subTypeName: '1st Edition' },
    ])).toBe(675.83);
    expect(pickUnlimitedMarket([
      { productId: 1, marketPrice: 56.77, subTypeName: 'Unlimited' },
      { productId: 1, marketPrice: 675.83, subTypeName: '1st Edition' },
    ])).toBe(56.77);
    expect(pickFirstEditionMarket([
      { productId: 1, marketPrice: 0.16, subTypeName: 'Unlimited' },
    ])).toBeNull();
    expect(pickFirstEditionMarket([
      { productId: 1, marketPrice: 0, subTypeName: '1st Edition' },
    ])).toBeNull();
  });
});
