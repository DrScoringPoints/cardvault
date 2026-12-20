import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { searchSetCodeQuery, searchSetCodePath, rankSearchCards } from '../src/lib/search-popup';

const src = (f: string) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');

describe('vc52 Beat blocker: no price pill on collection/binder tiles unless sorted by Price', () => {
  it('TrunkGrid renders a price pill only in the price-sort branch', () => {
    const s = src('components/TrunkGrid.tsx');
    expect(s).toContain('trunk-sort-price');
    expect(s).not.toMatch(/className="trunk-price-pill mono"/);
    expect(s).not.toContain('showPrice');
  });
  it('BinderView pockets render the price only when priceSort is on', () => {
    const s = src('components/BinderView.tsx');
    expect(s).toContain('{priceSort && <span className={"pocket-price mono pocket-sort-price"');
    expect(s).not.toContain('formatBinderCardPrice');
    expect(s).not.toContain('formatCardPrice');
  });
  it('Card Page All Printings tiles always show the printing price', () => {
    const s = src('components/AllPrintingsPanel.tsx');
    expect(s).toContain('printing-tile-price');
  });
});

describe('vc52 Beat nits', () => {
  it('All Printings rarity chips wrap instead of scrolling off-screen', () => {
    const css = src('styles.css');
    expect(css).toMatch(/\.all-printings-chips \{[^}]*flex-wrap: wrap/);
    expect(css).not.toMatch(/\.all-printings-chips \{[^}]*overflow-x: auto/);
  });
  it('Trophy Case gold label names wrap to 2 lines with no ellipsis', () => {
    const css = src('styles.css');
    const i = css.indexOf('vc52 (Beat nit): Trophy Case');
    expect(i).toBeGreaterThan(0);
    const block = css.slice(i);
    expect(block).toMatch(/-webkit-line-clamp: 2/);
    expect(block).toMatch(/text-overflow: clip !important/);
  });
  it('universal search recognises exact card set codes', () => {
    expect(searchSetCodeQuery('LOB-001')).toBe('LOB-001');
    expect(searchSetCodeQuery('lob-001')).toBe('LOB-001');
    expect(searchSetCodeQuery('LOB 001')).toBe('LOB-001');
    expect(searchSetCodeQuery('MAMS-EN007')).toBe('MAMS-EN007');
    expect(searchSetCodeQuery('loben001')).toBe('LOB-EN001');
    expect(searchSetCodeQuery('blue eyes')).toBe('');
    expect(searchSetCodeQuery('LOB')).toBe('');
    expect(searchSetCodeQuery('Dark Magician')).toBe('');
  });
  it('LOB-001 opens the exact LOB printing card page, viewing only', () => {
    expect(searchSetCodePath('Blue-Eyes White Dragon', 'LOB-001')).toBe('/card/Blue-Eyes%20White%20Dragon?scan=LOB-001');
  });
  it('a set code is not mistaken for a card name', () => {
    expect(rankSearchCards('LOB-001', ['Blue-Eyes White Dragon', 'Dark Magician'])).toEqual([]);
  });
  it('Dashboard resolves set-code queries through the scanner lookup', () => {
    const s = src('components/GlobalSearchBar.tsx');
    expect(s).toContain('resolveScan([code], state.data.collections)');
    expect(s).toContain('searchSetCodePath(t.name, t.code)');
  });
});
