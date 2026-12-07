import { describe, expect, it } from 'vitest';
import { importSheets } from '../src/lib/importer';
import { backfillOwnedPrinting, ownedPrintingLabel, ygoPrintingId } from '../src/lib/printings';
import { reducer } from '../src/lib/useStore';
import type { AppData, Card, CardPrinting, Collection } from '../src/lib/types';

const card = (p: Partial<Card> = {}): Card => ({
  id: 'e1', number: 'SR01-EN000', name: 'Ehther the Heavenly Monarch', rarity: 'Ultra Rare', price: 5, owned: true, ...p,
});
const binder = (cards: Card[]): Collection => ({ id: 'az', name: 'Special Binder (A-Z)', kind: 'binder', source: 'sheet', cards });
const st = (cards: Card[]) => ({ data: { version: 1, trunks: [], updatedAt: 'x', collections: [binder(cards)] } as AppData, loaded: true, notice: null });
type A = Parameters<typeof reducer>[1];

describe('binder owned printing', () => {
  it('import keeps column B (set code) and column D (rarity), e.g. Ehther = SR01-EN000 Ultra Rare', () => {
    const rows = [
      ['Special Binder (A-Z)'],
      ['Name', 'Set code #', 'Set', 'Rarity', 'TCGplayer Price', 'Owned'],
      ['Ehther the Heavenly Monarch', 'SR01-EN000', 'Emperor of Darkness Structure Deck', 'Ultra Rare', '$5.00', 'TRUE'],
    ];
    const res = importSheets([{ name: 'Special Binder (A-Z)', rows }]);
    const c = res.collections[0].cards[0];
    expect(res.collections[0].kind).toBe('binder');
    expect(c).toMatchObject({ name: 'Ehther the Heavenly Monarch', number: 'SR01-EN000', rarity: 'Ultra Rare', owned: true });
  });

  it('shows set code, rarity, and 1st Ed when marked; backfills ownedPrinting from the stored number', () => {
    const owned = card();
    expect(ownedPrintingLabel(owned)).toBe('SR01-EN000 · Ultra Rare');
    expect(ownedPrintingLabel(card({ ownedEdition: '1st' }))).toBe('SR01-EN000 · Ultra Rare · 1st Ed');
    const filled = backfillOwnedPrinting(owned);
    expect(filled.ownedPrinting).toBe(ygoPrintingId('SR01-EN000', 'Ultra Rare'));
    expect(backfillOwnedPrinting(card({ ownedPrinting: 'keep' })).ownedPrinting).toBe('keep');
    const loaded = reducer(st([owned]), { type: 'load', data: st([owned]).data } as A);
    expect(loaded.data.collections[0].cards[0].ownedPrinting).toBe(ygoPrintingId('SR01-EN000', 'Ultra Rare'));
  });

  it('switching printing updates number, rarity and price; basis follows the existing rule', () => {
    let s: ReturnType<typeof reducer> = st([card({ basis: 5 })]);
    const printing: CardPrinting = { id: 'RA04-ENxxx|secret rare', label: "Quarter Century Stampede", number: 'RA04-EN000', rarity: 'Secret Rare', price: 12 };
    s = reducer(s, { type: 'setOwnedPrinting', collectionId: 'az', cardId: 'e1', printingId: printing.id, printing } as A);
    const next = s.data.collections[0].cards[0];
    expect(next).toMatchObject({ number: 'RA04-EN000', rarity: 'Secret Rare', price: 12, ownedPrinting: printing.id });
    expect(ownedPrintingLabel(next)).toBe('RA04-EN000 · Secret Rare');
    expect(next.basis).toBe(12); // already owned: withBasis uses freshBasis of the new printing
  });
});
