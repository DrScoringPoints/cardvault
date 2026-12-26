import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { reducer } from '../src/lib/useStore';
import { emptyData, type AppData, type Collection } from '../src/lib/types';
import { mergeAppData } from '../src/lib/sync';
import { guardCollectionRows } from '../src/lib/catalog';
import { parseBackup } from '../src/lib/backup';
import { buildEraDrawers } from '../src/lib/vault-eras';

const st = (data: AppData) => ({ data, loaded: true } as unknown as Parameters<typeof reducer>[0]);
const trade: Collection = { id: 'trade-binder', name: 'Trade Binder', kind: 'custom', source: 'Custom', origin: 'custom', cards: [], cardsLoaded: true };
const create = (data: AppData) => (reducer(st(data), { type: 'addCollection', collection: trade }).data as AppData);
const has = (d: AppData) => d.collections.some((c) => c.id === 'trade-binder' && c.kind === 'custom');

describe('vc65: creating a binder', () => {
  it('a new binder is added, survives the load guards, a backup round trip and reload', () => {
    const d = create(emptyData());
    expect(has(d)).toBe(true);
    expect(has(guardCollectionRows(d))).toBe(true);
    expect(has(guardCollectionRows(parseBackup(JSON.parse(JSON.stringify(d))) as AppData))).toBe(true);
  });
  it('a new binder survives sync in both directions with a copy that does not have it', () => {
    const mine = create(emptyData());
    const other = emptyData();
    expect(has(guardCollectionRows(mergeAppData(mine, other)))).toBe(true);
    expect(has(guardCollectionRows(mergeAppData(other, mine)))).toBe(true);
  });
  it('on Collections it lands in Other & Custom', () => {
    const d = create(emptyData());
    const other = buildEraDrawers(d.collections).find((g) => g.era.id === 'other');
    expect(other?.collections.some((c) => c.id === 'trade-binder')).toBe(true);
  });
  it('the Binders page offers New Binder and lists custom binders; the modal says binder', () => {
    const bv = readFileSync('src/components/BindersView.tsx', 'utf8');
    expect(bv).toContain('＋ New Binder');
    expect(bv).toContain("c.kind === 'custom'");
    expect(bv).toContain('<NewCollectionModal');
    const modal = readFileSync('src/components/NewCollectionModal.tsx', 'utf8');
    expect(modal).toContain('<h2>New binder</h2>');
    expect(readFileSync('src/components/Dashboard.tsx', 'utf8')).toContain('＋ New Binder');
  });
});
