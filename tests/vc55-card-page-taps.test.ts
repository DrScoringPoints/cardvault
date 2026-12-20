import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { cardPagePath } from '../src/lib/card-page-path';
import { findPrintingHomes, markOwnedActions, markUnownedActions, setLinkForPrinting } from '../src/lib/printing-homes';
import type { Collection } from '../src/lib/types';

const src = (f: string) => fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');

const cols: Collection[] = [
  { id: 'magnificent-maestros', name: 'Magnificent Maestros', kind: 'set', source: 't', setCode: 'MAMS', cards: [
    { id: 'a', number: 'MAMS-EN007', name: 'Crimson Dragon Quetzalcoatl (extended art)', rarity: 'Ultra Rare', price: 30, owned: true, ownedPrinting: 'MAMS-EN007|ultra rare (extended art)' },
    { id: 'b', number: 'MAMS-EN010', name: 'Other Card', rarity: 'Common', price: 1, owned: false },
  ] },
  { id: 'personal-binder', name: 'Personal Binder', kind: 'binder', source: 't', cards: [
    { id: 'p', number: 'SDY-006', name: 'Dark Magician', rarity: 'Ultra Rare', price: 2, owned: true, ownedPrinting: 'SDY-006|ultra rare' },
  ] },
  { id: 'special-binder-a-z', name: 'Special Binder (A-Z)', kind: 'binder', source: 't', cards: [] },
];

describe('vc55 card taps open the Card Page', () => {
  it('Top 25 no longer renders the read-only poll detail modal and opens the Card Page', () => {
    const t = src('components/Top25View.tsx');
    expect(t).not.toContain('poll-detail-fullscreen');
    expect(t).toContain('go(cardPagePath(item.entry.name, item.entry.number, item.entry.rarity))');
  });
  it('collection trunk grid, binder pockets and list rows open the Card Page, no Vault Card Sheet', () => {
    const c = src('components/CollectionView.tsx');
    expect(c).not.toContain('VaultCardSheet');
    expect(c).not.toContain('setSelectedCard');
    expect((c.match(/onSelect=\{openCardPage\}/g) ?? []).length).toBe(2);
    const b = src('components/BinderView.tsx');
    expect(b).toContain('className="pocket-main" onClick={() => onOpen(shown)}');
    expect(b).not.toContain('onToggle(shown)');
    expect(b).toContain('pocket-move');
  });
  it('card page path keeps the printing', () => {
    expect(cardPagePath('Dark Magician')).toBe('/card/Dark%20Magician');
    expect(cardPagePath('Dark Magician', 'SDY-006', 'Ultra Rare')).toBe('/card/Dark%20Magician?code=SDY-006&rarity=Ultra+Rare');
  });
  it('redundant scan icon is gone from sub-screen search bars, kept on Vault Home', () => {
    const app = src('App.tsx');
    expect(app).toContain('<GlobalSearchBar showScan />');
    expect(app).toContain('<GlobalSearchBar />');
  });
});

describe('vc55 Card Page printing selection', () => {
  it('finds an owned set printing and an owned binder printing', () => {
    const q = findPrintingHomes(cols, 'Crimson Dragon Quetzalcoatl (extended art)', { setCode: 'MAMS-EN007', setName: 'Magnificent Maestros', rarity: "Ultra Rare (extended art)", price: 30 });
    expect(q[0]?.owned).toBe(true);
    const d = findPrintingHomes(cols, 'Dark Magician', { setCode: 'SDY-006', setName: 'Starter Deck: Yugi', rarity: 'Ultra Rare', price: 2 });
    expect(d[0]?.owned).toBe(true);
    expect(d[0]?.col.id).toBe('personal-binder');
  });
  it('marks an unowned tracked set row owned, and unmarks an owned one', () => {
    const a = markOwnedActions(cols, 'Other Card', { setCode: 'MAMS-EN010', setName: 'Magnificent Maestros', rarity: 'Common', price: 1 });
    expect(a[0]).toMatchObject({ type: 'setOwnedPrinting', collectionId: 'magnificent-maestros', cardId: 'b' });
    const u = markUnownedActions(cols, 'Crimson Dragon Quetzalcoatl (extended art)', { setCode: 'MAMS-EN007', setName: 'Magnificent Maestros', rarity: 'Ultra Rare (extended art)', price: 30 });
    expect(u).toEqual([expect.objectContaining({ type: 'toggle', collectionId: 'magnificent-maestros', cardId: 'a' })]);
  });
  it('an untracked printing is added to Special Binder (A-Z)', () => {
    const a = markOwnedActions(cols, 'Dark Magician', { setCode: 'LOB-005', setName: 'Legend of Blue Eyes White Dragon', rarity: 'Ultra Rare', price: 100 });
    expect(a[0]).toMatchObject({ type: 'addCard', collectionId: 'special-binder-a-z' });
    expect((a[0] as unknown as { card: { owned: boolean; number: string } }).card).toMatchObject({ owned: true, number: 'LOB-005' });
  });
  it('links a printing to its tracked set', () => {
    expect(setLinkForPrinting(cols, 'MAMS-EN007')?.path).toBe('/c/magnificent-maestros');
  });
});
