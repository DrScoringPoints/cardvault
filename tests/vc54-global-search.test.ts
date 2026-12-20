import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { matchingSetsFor, GLOBAL_SEARCH_PLACEHOLDER } from '../src/components/GlobalSearchBar';
import { rankSearchCards, searchSetCodeQuery, searchSetCodePath, shouldOpenSearchPopup } from '../src/lib/search-popup';
import type { Collection } from '../src/lib/types';

const src = (f: string) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');

const cols = [
  { id: 'legend-of-blue-eyes-white-dragon', name: 'Legend of Blue Eyes White Dragon', kind: 'set', setCode: 'LOB', cards: [{ name: 'Blue-Eyes White Dragon', owned: true }] },
  { id: 'metal-raiders', name: 'Metal Raiders', kind: 'set', setCode: 'MRD', cards: [{ name: 'Dark Magician', owned: false }] },
  { id: 'personal-binder', name: 'Personal Binder', kind: 'binder', cards: [{ name: 'Dark Magician Girl', owned: true }] },
] as unknown as Collection[];

describe('vc54 universal search bar in every menu', () => {
  it('App renders GlobalSearchBar on the Vault Home and in the header of every sub screen', () => {
    const app = src('App.tsx');
    expect(app).toContain('vault-home-search-row');
    expect(app).toContain('vault-sub-search-row global-search-row');
    expect((app.match(/<GlobalSearchBar( showScan)? \/>/g) ?? []).length).toBe(2);
    expect(app).not.toContain('SetSearchBox');
    expect(app).not.toContain("kind === 'search' && (");
  });
  it('Collections no longer has its own duplicate search bar, but keeps the sort dropdown', () => {
    const d = src('components/Dashboard.tsx');
    expect(d).not.toContain('vault-search-form');
    expect(d).toContain('vault-sort-select');
    expect(d).toContain('Sync Sets');
  });
  it('has the placeholder, Search submit and Scan buttons, and opens on Enter / Android Search key', () => {
    const g = src('components/GlobalSearchBar.tsx');
    expect(GLOBAL_SEARCH_PLACEHOLDER).toBe('Search cards, sets, or codes…');
    expect(g).toContain('onSubmit={onSubmit}');
    expect(g).toContain("e.key === 'Enter' || e.keyCode === 13");
    expect(g).toContain('enterKeyHint="search"');
    expect(g).toContain('global-search-scan');
    expect(shouldOpenSearchPopup('typing', 'dark magician')).toBe(false);
    expect(shouldOpenSearchPopup('submit', 'dark magician')).toBe(true);
  });
});

describe('vc54 card search results', () => {
  it('bundled card-names.json exists and lists Dark Magician family names', () => {
    const url = new URL('../public/card-names.json', import.meta.url);
    expect(existsSync(url)).toBe(true);
    const names = (JSON.parse(readFileSync(url, 'utf8')) as { names: string[] }).names;
    expect(names.length).toBeGreaterThan(10000);
    const hits = rankSearchCards('dark magician', names, cols);
    expect(hits.length).toBeGreaterThanOrEqual(10);
    expect(hits.length).toBeLessThanOrEqual(15);
    expect(hits[0].name).toBe('Dark Magician');
    expect(new Set(hits.map((h) => h.name.toLowerCase())).size).toBe(hits.length);
  });
  it('still finds local collection cards when card-names.json is unavailable', () => {
    const hits = rankSearchCards('dark magician', [], cols);
    expect(hits.map((h) => h.name)).toEqual(expect.arrayContaining(['Dark Magician', 'Dark Magician Girl']));
  });
  it('loadCardNames tries relative paths and does not cache a failure forever', () => {
    const y = src('lib/ygo.ts');
    expect(y).toContain("'./card-names.json'");
    expect(y).toContain('if (!n) namesMem = undefined;');
  });
  it('LOB-001 resolves to the exact LOB printing page', () => {
    expect(searchSetCodeQuery('LOB-001')).toBe('LOB-001');
    expect(searchSetCodePath('Blue-Eyes White Dragon', 'LOB-001')).toBe('/card/Blue-Eyes%20White%20Dragon?scan=LOB-001');
  });
  it('Matching Sets finds sets by name, by set code, and by a card printing code', () => {
    expect(matchingSetsFor('metal raiders', cols).map((h) => h.id)).toContain('metal-raiders');
    expect(matchingSetsFor('MRD', cols).map((h) => h.id)).toContain('metal-raiders');
    expect(matchingSetsFor('LOB-001', cols).map((h) => h.id)).toContain('legend-of-blue-eyes-white-dragon');
    expect(matchingSetsFor('metal raiders', cols).length).toBeLessThanOrEqual(4);
  });
});
