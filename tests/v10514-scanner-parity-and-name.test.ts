import { describe, expect, it } from 'vitest';
import {
  correctSetCodePrefix,
  decideScan,
  findScanCandidates,
  notNeededMessage,
  parseScannedSetCode,
  pickScanDestination,
  RecentScanGate,
} from '../src/lib/scan-v13';
import {
  foldAz,
  isMainSetCode,
  mainSetHolding,
  SPECIAL_BINDER_ID,
} from '../src/lib/binder-dedupe';
import { matchScannedName, scanNameLines } from '../src/lib/scan-name';
import { rankNameHits } from '../src/lib/name-search';
import type { AppData, Card, Collection } from '../src/lib/types';

function makeCard(overrides: Partial<Card> & { number: string; name: string }): Card {
  return {
    id: `${overrides.number}:${overrides.name}`,
    rarity: 'Common',
    price: 0.25,
    owned: false,
    ...overrides,
  };
}

function makeCol(overrides: Partial<Collection> & { id: string; name: string; kind: Collection['kind'] }): Collection {
  return {
    source: 'test',
    cards: [],
    ...overrides,
  };
}

describe('1.0.5.13 strict set-code parsing & OCR fixes', () => {
  it('parses exact set codes cleanly', () => {
    expect(parseScannedSetCode('PHHY-EN075')).toEqual({ code: 'PHHY-EN075', exact: true, raw: 'PHHY-EN075' });
    expect(parseScannedSetCode('RA04-EN285')).toEqual({ code: 'RA04-EN285', exact: true, raw: 'RA04-EN285' });
  });

  it('repairs shiny-card OCR look-alikes in digits and prefix', () => {
    const p1 = parseScannedSetCode('MZMU-EN02O');
    expect(p1).toEqual({ code: 'MZMU-EN020', exact: false, raw: 'MZMU-EN02O' });

    const p2 = parseScannedSetCode('RAO4-EN285');
    expect(p2).toEqual({ code: 'RAO4-EN285', exact: true, raw: 'RAO4-EN285' });
    const fixed = correctSetCodePrefix(p2!, (c) => c === 'RA04-EN285');
    expect(fixed.code).toBe('RA04-EN285');
    expect(fixed.exact).toBe(false);
  });

  it('never mistakes card names like KASHTIRA BIG BANG for a set code', () => {
    expect(parseScannedSetCode('KASHTIRA BIG BANG')).toBeNull();
    expect(parseScannedSetCode('DARK MAGICIAN GIRL')).toBeNull();
    expect(parseScannedSetCode('BLUE-EYES WHITE DRAGON')).toBeNull();
  });
});

describe('1.0.5.13 Special Binder dedupe & not-needed behavior (Kashtira Big Bang)', () => {
  const phhy = makeCol({
    id: 'set-phhy',
    name: 'Photon Hypernova',
    kind: 'set',
    setCode: 'PHHY',
    cards: [makeCard({ number: 'PHHY-EN075', name: 'Kashtira Big Bang', rarity: 'Common', owned: false })],
  });
  const az = makeCol({
    id: SPECIAL_BINDER_ID,
    name: 'Special Binder (A-Z)',
    kind: 'binder',
    cards: [
      makeCard({ number: 'MP24-EN331', name: 'Kashtira Big Bang', rarity: 'Ultra Rare', owned: false }),
      makeCard({ number: 'RA04-EN285', name: 'Quarter Century Exclusive', rarity: 'Quarter Century Secret Rare', owned: false }),
    ],
  });
  const personal = makeCol({
    id: 'personal-binder-1',
    name: 'Personal Binder',
    kind: 'binder',
    cards: [makeCard({ number: 'MP24-EN331', name: 'Kashtira Big Bang', rarity: 'Ultra Rare', owned: false })],
  });

  it('blocks adding Kashtira Big Bang (MP24) to Special Binder when Photon Hypernova is tracked', () => {
    const dest = pickScanDestination(
      [phhy, az, personal],
      {
        name: 'Kashtira Big Bang',
        printing: { id: 'MP24-EN331|ultra rare', label: '25th Anniversary Tin', number: 'MP24-EN331', rarity: 'Ultra Rare', price: 1.0 },
      },
      '2026-12-19T00:00:00.000Z',
    );
    expect(dest?.collectionId).toBe(SPECIAL_BINDER_ID);

    const hit = mainSetHolding([phhy, az, personal], 'Kashtira Big Bang', ['PHHY-EN075', 'MP24-EN331']);
    expect(hit).not.toBeNull();
    expect(hit!.collection.name).toBe('Photon Hypernova');
    expect(hit!.owned).toBe(false);
    expect(notNeededMessage('MP24-EN331', 'Kashtira Big Bang', hit!)).toBe(
      'MP24-EN331 is not needed. Kashtira Big Bang is needed for Photon Hypernova (PHHY-EN075), so it was not added to Special Binder.',
    );
  });

  it('ignores promo codes sold with a set and allows RA04-only cards in Special Binder', () => {
    expect(isMainSetCode('PHHY-EN075')).toBe(true);
    expect(isMainSetCode('PHHY-ENSP1')).toBe(false);
    expect(isMainSetCode('PHHY-ENP01')).toBe(false);

    const ra04Only = mainSetHolding([phhy, az], 'Quarter Century Exclusive', ['RA04-EN285', 'PHHY-ENSP1']);
    expect(ra04Only).toBeNull();
  });

  it('foldAz drops unowned Special Binder duplicates while keeping RA04-only cards and Personal Binder untouched', () => {
    const data: AppData = { version: 1, collections: [phhy, az, personal], trunks: [], updatedAt: '2026-12-19T00:00:00.000Z' };
    const next = foldAz(data, '2026-12-19T00:00:00.000Z');
    const nextAz = next.collections.find((c) => c.id === SPECIAL_BINDER_ID)!;
    const nextPersonal = next.collections.find((c) => c.id === 'personal-binder-1')!;

    expect(nextAz.cards.map((c) => c.name)).toEqual(['Quarter Century Exclusive']);
    expect(nextPersonal.cards.map((c) => c.name)).toEqual(['Kashtira Big Bang']);
  });

  it('decideScan auto-adds exact unowned single-rarity code and gates immediate duplicates', () => {
    const gate = new RecentScanGate(10_000);
    const parsed = parseScannedSetCode('PHHY-EN075')!;
    const cands = findScanCandidates('PHHY-EN075', [phhy]);
    const d1 = decideScan(parsed, cands, [phhy], gate, 1000);
    expect(d1.kind).toBe('auto-add');
    gate.mark(d1.key, 1000);
    const d2 = decideScan(parsed, cands, [phhy], gate, 2000);
    expect(d2.kind).toBe('duplicate');
  });
});

describe('1.0.5.14 card-name scanning fallback', () => {
  const names = [
    'Kashtira Big Bang',
    'Kashtira Fenrir',
    'Kashtira Unicorn',
    'Dark Magician',
    'Dark Magician Girl',
    'Blue-Eyes White Dragon',
    'Five-Headed Dragon',
  ];

  it('matches exact card name with punctuation/case folded', () => {
    expect(matchScannedName('KASHTIRA BIG BANG', names)).toEqual({ kind: 'one', name: 'Kashtira Big Bang' });
    expect(matchScannedName('FIVE HEADED DRAGON', names)).toEqual({ kind: 'one', name: 'Five-Headed Dragon' });
  });

  it('joins a long name split across two OCR lines', () => {
    expect(matchScannedName('Dark Magician\nGirl\nDARK', names)).toEqual({ kind: 'one', name: 'Dark Magician Girl' });
  });

  it('allows a stray trailing OCR glyph after the name', () => {
    expect(matchScannedName('Kashtira Big Bang ^', names)).toEqual({ kind: 'one', name: 'Kashtira Big Bang' });
  });

  it('matches partial reads like Search: one hit opens, several return choices', () => {
    expect(matchScannedName('Kashtira Big Ba', names)).toEqual({ kind: 'one', name: 'Kashtira Big Bang' });
    const r = matchScannedName('KASHTIRA', names);
    expect(r.kind).toBe('several');
    if (r.kind === 'several') {
      expect(r.names).toEqual(rankNameHits(names, 'KASHTIRA').slice(0, 8));
      expect(r.query).toBe('KASHTIRA');
    }
  });

  it('ignores set codes, ATK/DEF lines, and garbage text', () => {
    expect(scanNameLines('MP24-EN331\nPHHY-EN075\nKashtira Big Bang')).toEqual(['Kashtira Big Bang']);
    expect(matchScannedName('MP24-EN331', names)).toEqual({ kind: 'none' });
    expect(matchScannedName('ATK/2500 DEF/2000', names)).toEqual({ kind: 'none' });
    expect(matchScannedName('zzqx vvbn wpo', names)).toEqual({ kind: 'none' });
  });
});
