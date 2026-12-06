import { describe, expect, it, beforeEach } from 'vitest';
import { hasExportableData, isUpcomingDate, matchesOwnedPrinting, setListNeedsReload, tileProgress, userFacingCollectionCount } from '../src/lib/stats';
import { getAutoSync, needsExportReminder, recordBackup, recordExport, snoozeBackupReminder, BACKUP_SNOOZE_MS, EXPORT_REMINDER_MS } from '../src/lib/settings';
import type { Collection } from '../src/lib/types';

const mem = new Map<string, string>();
const ls = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => { mem.set(k, String(v)); },
  removeItem: (k: string) => { mem.delete(k); },
  clear: () => { mem.clear(); },
};
Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true });

const col = (p: Partial<Collection> & Pick<Collection, 'id' | 'name'>): Collection => ({
  kind: 'set', source: 'YGOPRODeck', origin: 'catalog', cards: [], ...p,
});

describe('tileProgress', () => {
  it('uses officialCount on an unopened catalog tile, or shows an em dash', () => {
    const open = tileProgress(col({ id: 'dama', name: 'Dawn of Majesty', officialCount: 101, cardsLoaded: false, cards: [] }));
    expect(open.countLabel).toBe('0 / 101 cards');
    expect(open.status).toBe('Open to load list');
    expect(open.pending).toBe(true);
    const unknown = tileProgress(col({ id: 'x', name: 'X', cardsLoaded: false, cards: [] }));
    expect(unknown.countLabel).toBe('—');
  });
  it('does not call a $0-priced unowned set Complete', () => {
    const t = tileProgress(col({
      id: 'sude', name: 'Supreme Darkness', officialCount: 2, cardsLoaded: true,
      cards: [
        { id: '1', number: 'SUDA-EN001', name: 'A', rarity: 'Common', price: null, owned: false },
        { id: '2', number: 'SUDA-EN002', name: 'B', rarity: 'Common', price: 0 as unknown as number, owned: false },
      ],
    }));
    expect(t.status).not.toMatch(/Complete/);
    expect(t.pct).toBe(0);
    expect(t.countLabel).toBe('0 / 2 cards');
  });
});

describe('matchesOwnedPrinting', () => {
  it('requires set code and rarity, so a Starlight is not marked owned from an Ultra', () => {
    const ultra = { number: 'RA05-EN083', rarity: 'Ultra Rare', owned: true };
    const star = { setCode: 'RA05-EN083', rarity: 'Starlight Rare' };
    const ultraP = { setCode: 'RA05-EN083', rarity: 'Ultra Rare' };
    expect(matchesOwnedPrinting(ultra, star)).toBe(false);
    expect(matchesOwnedPrinting(ultra, ultraP)).toBe(true);
    expect(matchesOwnedPrinting({ ...ultra, owned: false }, ultraP)).toBe(false);
  });
});

describe('userFacingCollectionCount', () => {
  it('counts only imported and custom collections, not catalog tiles', () => {
    const cols: Collection[] = [
      col({ id: 'c1', name: 'Catalog', origin: 'catalog', source: 'YGOPRODeck' }),
      col({ id: 'c2', name: 'Imported', origin: 'import', source: 'Alpha', kind: 'set' }),
      col({ id: 'c3', name: 'Picks', origin: 'custom', source: 'Custom', kind: 'custom' }),
    ];
    expect(userFacingCollectionCount(cols)).toBe(2);
  });
});

describe('backup reminder and auto-sync default', () => {
  beforeEach(() => { mem.clear(); });

  it('keeps auto-sync off unless the opt-in flag is set', () => {
    expect(getAutoSync()).toBe(false);
  });

  it('hides immediately after a backup or GitHub Sync, and honors a 7-day snooze', () => {
    expect(needsExportReminder(true, Date.now())).toBe(true);
    recordExport();
    expect(needsExportReminder(true, Date.now())).toBe(false);
    mem.clear();
    recordBackup();
    expect(needsExportReminder(true, Date.now())).toBe(false);
    expect(needsExportReminder(true, Date.now() + EXPORT_REMINDER_MS + 1000)).toBe(true);
    mem.clear();
    snoozeBackupReminder();
    expect(needsExportReminder(true, Date.now())).toBe(false);
    expect(needsExportReminder(true, Date.now() + BACKUP_SNOOZE_MS - 1000)).toBe(false);
    expect(needsExportReminder(true, Date.now() + BACKUP_SNOOZE_MS + 1000)).toBe(true);
  });
});

describe('compacted catalog tiles reload', () => {
  it('does not treat a 2-tick remnant of a 101-card set as complete', () => {
    const c = col({
      id: 'dama', name: 'Dawn of Majesty', officialCount: 101, cardsLoaded: false, origin: 'catalog', source: 'YGOPRODeck',
      cards: [{ id: '1', number: 'DAMA-EN001', name: 'A', rarity: 'Ultra Rare', price: 1, owned: true }],
    });
    const t = tileProgress(c);
    expect(setListNeedsReload(c)).toBe(true);
    expect(t.pending).toBe(true);
    expect(t.countLabel).toBe('1 / 101 cards');
    expect(t.status).toBe('Open to load list');
    expect(t.status).not.toMatch(/Complete/);
  });
});

describe('upcoming sets and exportable data', () => {
  it('labels a future TCG date as upcoming and not a past or today date', () => {
    const now = new Date(2026, 11, 6); // Dec 6, 2026 local
    expect(isUpcomingDate('2027-01-28', now)).toBe(true);
    expect(isUpcomingDate('2026-12-06', now)).toBe(false);
    expect(isUpcomingDate('2021-08-12', now)).toBe(false);
    expect(isUpcomingDate(undefined, now)).toBe(false);
  });
  it('treats only collections that have cards as exportable', () => {
    expect(hasExportableData([col({ id: 'empty', name: 'Wishlist', origin: 'custom', source: 'Custom', kind: 'custom', cards: [] })])).toBe(false);
    expect(hasExportableData([col({ id: 'has', name: 'Wishlist', origin: 'custom', source: 'Custom', kind: 'custom', cards: [{ id: '1', number: '', name: 'A', rarity: '', price: null, owned: false }] })])).toBe(true);
  });
});
