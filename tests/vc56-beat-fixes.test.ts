import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { cardPagePath } from '../src/lib/card-page-path';
import { findPrintingHomes } from '../src/lib/printing-homes';
import type { Collection } from '../src/lib/types';

const src = (f: string) => fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
const css = src('styles.css');

describe('vc56 Beat vc55 fixes', () => {
  it('hero printing chip ★ Owned uses live collection state, not the flag from when the tile was tapped', () => {
    const c = src('components/CardPage.tsx');
    expect(c).toContain("{heroOwned && <span className=\"ok small\">★ Owned</span>}");
    expect(c).not.toContain('heroPrinting.owned &&');
    expect(c).toContain('findPrintingHomes(state.data.collections, info?.name ?? name, heroPrinting)');
  });
  it('live ownership flips with the collection for a printing saved in Special Binder (BPT-001)', () => {
    const p = { setCode: 'BPT-001', setName: 'Booster Pack Tin', rarity: 'Secret Rare', price: 63.01 };
    const mk = (owned: boolean): Collection[] => [{ id: 'special-binder-a-z', name: 'Special Binder (A-Z)', kind: 'binder', source: 't', cards: [
      { id: 'x', number: 'BPT-001', name: 'Dark Magician', rarity: 'Secret Rare', price: 63.01, owned, ownedPrinting: 'BPT-001|secret rare' },
    ] }];
    expect(findPrintingHomes(mk(false), 'Dark Magician', p).some((h) => h.owned)).toBe(false);
    expect(findPrintingHomes(mk(true), 'Dark Magician', p).some((h) => h.owned)).toBe(true);
  });
  it('Portfolio Trophy Case taps pass the trophy printing code and rarity', () => {
    const p = src('components/Portfolio.tsx');
    expect(p).toContain('go(cardPagePath(e.name, e.number, e.rarity))');
    expect(cardPagePath('Crimson Dragon Quetzalcoatl (extended art)', 'MAMS-EN007', 'Ultra Rare (Extended Art)')).toContain('?code=MAMS-EN007&rarity=Ultra+Rare+%28Extended+Art%29');
  });
  it('narrow-phone CSS gives the home search room and puts the trunk filter on its own row', () => {
    expect(css).toContain('.vault-home-search-row .global-search-form input.global-search-input { padding: 0 6px; font-size: 13px; }');
    expect(css).toContain('.tf-trunk-tools .tf-trunk-search { flex: 1 0 100%; order: -1;');
  });
});
