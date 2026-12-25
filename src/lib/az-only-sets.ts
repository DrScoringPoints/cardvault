/**
 * vc62 (Devin, Nov 22 2026: Magnificent Monsters (MAMO) lives in Special Binder (A-Z) and is not its own set).
 * Sets listed in the data's "azOnlySetCodes" (starts with MAMO) are never kept or re-added as set collections.
 * On load / import / sync their set collection is moved to the trashed list, its owned cards move into A-Z,
 * and the set's A-Z rows come back as needed rows when no other collection covers the card.
 */
import type { AppData, Card, Collection } from './types';
import { rowAnyOwned } from './types';
import { SPECIAL_BINDER_ID, isAzBinder } from './binder-dedupe';
import { foldName } from './name-search';
import { baseCardName } from './search-popup';
import { rowKey } from './row-identity';
import mamoRows from '../data/az-only-mamo-rows.json';

export const DEFAULT_AZ_ONLY_SET_CODES = ['MAMO'];

interface SeedRow { number: string; name: string; rarity: string; price?: number; set?: string; note?: string; inTrackedSet?: string }
/** The A-Z rows each A-Z-only set had in Special Binder (A-Z) before it was split out (MAMO: the 40 rows of Dec 6 2026). */
const SEED_ROWS: Record<string, SeedRow[]> = { MAMO: mamoRows as SeedRow[] };

type WithAzOnly = { azOnlySetCodes?: string[]; azOnlyMigratedAt?: string };

const prefixOf = (code: string | undefined) => (code ?? '').trim().toUpperCase().split('-')[0];
const nameKey = (n: string | undefined) => foldName(baseCardName(n ?? ''));

/** Set codes that live in Special Binder (A-Z) instead of their own set: the saved list plus the defaults. */
export function azOnlySetCodes(data: WithAzOnly): string[] {
  const saved = Array.isArray(data.azOnlySetCodes) ? data.azOnlySetCodes : [];
  return [...new Set([...DEFAULT_AZ_ONLY_SET_CODES, ...saved].map((c) => prefixOf(c)).filter(Boolean))];
}

export function isAzOnlySet(col: Pick<Collection, 'kind' | 'setCode' | 'id' | 'name'>, codes: string[]): boolean {
  if (col.kind !== 'set') return false;
  const code = prefixOf(col.setCode);
  if (code && codes.includes(code)) return true;
  return codes.includes('MAMO') && (col.id === 'magnificent-monsters' || /^magnificent monsters$/i.test(col.name.trim()));
}

/** True when a catalog set (by code) is an A-Z-only set and must not be added as its own set. */
export function isAzOnlyCatalogSet(data: WithAzOnly, code: string | undefined, name?: string): boolean {
  const codes = azOnlySetCodes(data);
  const p = prefixOf(code);
  if (p && codes.includes(p)) return true;
  return codes.includes('MAMO') && /^magnificent monsters$/i.test((name ?? '').trim());
}

export interface AzOnlyReport {
  removedSets: string[];
  ownedMoved: string[];
  ownedCoveredElsewhere: string[];
  neededAdded: string[];
  neededSkipped: string[];
}

/**
 * Idempotent: once no A-Z-only set collection is left and the list is saved, nothing changes.
 */
export function migrateAzOnlySets<T extends Pick<AppData, 'collections' | 'trashed'> & WithAzOnly>(data: T, at = new Date().toISOString()): { data: T; report: AzOnlyReport } {
  const report: AzOnlyReport = { removedSets: [], ownedMoved: [], ownedCoveredElsewhere: [], neededAdded: [], neededSkipped: [] };
  const codes = azOnlySetCodes(data);
  // vc63: seed cards printed in a tracked set go into that set first, so the A-Z seed step sees them held there.
  data = placeTrackedSeedRows(data, codes);
  const savedSame = Array.isArray(data.azOnlySetCodes) && codes.every((c) => data.azOnlySetCodes!.includes(c)) && data.azOnlySetCodes.length === codes.length;
  const targets = data.collections.filter((c) => isAzOnlySet(c, codes));
  if (!targets.length && savedSame) {
    let stamped = data;
    if (!data.azOnlyMigratedAt) {
      const t = migrationTrashTime(data, codes);
      if (t) stamped = { ...data, azOnlyMigratedAt: t };
    }
    return { data: restoreAzOnlyRows(placeTrackedSeedRows(stamped, codes), codes), report };
  }

  let collections = data.collections.filter((c) => !targets.includes(c));
  let trashed = [...(data.trashed ?? [])];
  const azIdx = collections.findIndex((c) => c.id === SPECIAL_BINDER_ID || isAzBinder(c));
  const az = azIdx >= 0 ? collections[azIdx] : null;

  if (az) {
    let azCards = [...az.cards];
    let azRemoved = [...(az.removed ?? [])];
    const others = () => collections.filter((c) => c !== az && c.kind !== undefined);
    const elsewhere = (name: string) => others().some((c) => c.cards.some((x) => nameKey(x.name) === nameKey(name)));
    const azHas = (name: string) => azCards.some((x) => nameKey(x.name) === nameKey(name));
    const clearTombstone = (row: Pick<Card, 'number' | 'name'>) => { const k = rowKey(row); azRemoved = azRemoved.filter((r) => r.key !== k); };
    const usedIds = new Set(azCards.map((c) => c.id));
    const freshId = (base: string) => { let id = base; let i = 2; while (usedIds.has(id)) id = base + '-' + i++; usedIds.add(id); return id; };

    for (const set of targets) {
      report.removedSets.push(set.id);
      for (const card of set.cards) {
        if (!rowAnyOwned(card)) continue; // unowned set rows are covered by the seed rows below
        if (elsewhere(card.name)) {
          // The card already has a copy in another collection, so it does not go in A-Z. Keep the owned copy
          // on that other row only if that row is not owned; otherwise the other collection already owns it.
          const home = others().find((c) => c.cards.some((x) => nameKey(x.name) === nameKey(card.name) && !rowAnyOwned(x)));
          if (home) {
            const idx = home.cards.findIndex((x) => nameKey(x.name) === nameKey(card.name) && !rowAnyOwned(x));
            const target = home.cards[idx];
            const moved: Card = { ...target, owned: true, ownedPrinting: card.ownedPrinting ?? target.ownedPrinting, ownedUpdatedAt: at };
            for (const k of ['ownedEdition', 'condition', 'qty', 'paid', 'basis', 'addedAt', 'extraOwned'] as const) {
              if (card[k] != null && (moved as unknown as Record<string, unknown>)[k] == null) (moved as unknown as Record<string, unknown>)[k] = card[k];
            }
            const cards = [...home.cards]; cards[idx] = moved;
            collections = collections.map((c) => (c === home ? { ...c, cards, updatedAt: at } : c));
          } else if (card.owned || (card.extraOwned ?? []).some((e) => !e.deleted)) {
            // Owned elsewhere already: keep this copy too rather than lose it, as an A-Z row is the only safe home.
            // (Not expected for MAMO: none of its owned cards are in another collection.)
          }
          if (!home) {
            // fall through to A-Z so an owned copy is never dropped
          } else {
            report.ownedCoveredElsewhere.push(card.number + ' ' + card.name);
            continue;
          }
        }
        const existingIdx = azCards.findIndex((x) => nameKey(x.name) === nameKey(card.name));
        if (existingIdx >= 0) {
          const ex = azCards[existingIdx];
          if (!rowAnyOwned(ex)) {
            azCards[existingIdx] = { ...ex, ...pickOwnedFields(card), owned: true, ownedUpdatedAt: at };
            clearTombstone(ex);
          }
          report.ownedMoved.push(card.number + ' ' + card.name);
          continue;
        }
        const moved: Card = { ...card, id: freshId(az.id + ':azonly-' + card.number.toLowerCase()), ownedUpdatedAt: at };
        delete moved.page; delete moved.slot; delete moved.slotUpdatedAt;
        clearTombstone(moved);
        azCards.push(moved);
        report.ownedMoved.push(card.number + ' ' + card.name);
      }
    }

    // Needed rows: the set's A-Z rows, only when no other collection covers the card and it is not printed in a tracked set.
    const seedCodes = targets.length ? [...new Set([...targets.map((t) => prefixOf(t.setCode) || 'MAMO'), ...codes])] : codes;
    for (const code of seedCodes) {
      for (const seed of SEED_ROWS[code] ?? []) {
        // Only rows that were taken out of A-Z (tombstoned) or never restored; a row the user deleted by hand after
        // the migration is not re-added because the migration only runs while the set collection exists.
        if (!targets.length) break;
        if (azHas(seed.name)) { continue; }
        if (elsewhere(seed.name)) { report.neededSkipped.push(seed.number + ' ' + seed.name + ' (in another collection)'); continue; }
        const tracked = TRACKED_SET_PRINTINGS[seed.number.toUpperCase()];
        if (tracked && collections.some((c) => c.kind === 'set' && prefixOf(c.setCode) === tracked.setCode)) { report.neededSkipped.push(seed.number + ' ' + seed.name + ' (printed in ' + tracked.setCode + ')'); continue; }
        // vc63: no hardcoded "printed in JUSH" skip. A seed card printed in a tracked set is placed in that set
        // (placeTrackedSeedRows) when the set does not list it yet, and is skipped here only if a collection holds it.
        const row: Card = { id: freshId(az.id + ':azonly-' + seed.number.toLowerCase()), number: seed.number, name: seed.name, rarity: seed.rarity, price: seed.price ?? 0, owned: false };
        if (seed.set) row.set = seed.set;
        if (seed.note) row.note = seed.note;
        clearTombstone(row);
        azCards.push(row);
        report.neededAdded.push(seed.number + ' ' + seed.name);
      }
    }
    if (targets.length) {
      collections = collections.map((c, i) => (i === azIdx ? { ...c, cards: azCards, removed: azRemoved, updatedAt: at } : c));
    }
  } else if (targets.length) {
    // No A-Z binder: keep the set rather than lose its cards.
    return { data, report };
  }

  for (const set of targets) {
    if (!collections.includes(set)) {
      const prev = trashed.find((t) => t.id === set.id);
      if (!prev) trashed.push({ id: set.id, at });
      else if (prev.at < at) trashed = trashed.map((t) => (t.id === set.id ? { id: t.id, at } : t));
    }
  }
  const migratedAt = data.azOnlyMigratedAt ?? (targets.length ? at : migrationTrashTime({ trashed }, codes));
  const out = { ...data, collections, trashed, azOnlySetCodes: codes, ...(migratedAt ? { azOnlyMigratedAt: migratedAt } : {}) };
  return { data: restoreAzOnlyRows(placeTrackedSeedRows(out, codes), codes), report };
}

function pickOwnedFields(card: Card): Partial<Card> {
  const out: Partial<Card> = {};
  for (const k of ['ownedPrinting', 'ownedEdition', 'condition', 'qty', 'paid', 'basis', 'addedAt', 'extraOwned'] as const) {
    if (card[k] != null) (out as Record<string, unknown>)[k] = card[k];
  }
  return out;
}

/** Seed rows that are printed in a tracked set (YGOPRODeck: Dracotail Lukias JUSH-EN001, K9-17 Izuna JUSH-EN031). */
const TRACKED_SET_PRINTINGS: Record<string, { setCode: string; number: string; rarity: string }> = {
  'MAMO-EN061': { setCode: 'JUSH', number: 'JUSH-EN001', rarity: 'Ultra Rare' },
  'MAMO-EN062': { setCode: 'JUSH', number: 'JUSH-EN031', rarity: 'Ultra Rare' },
};

/** Earliest trash time of an A-Z-only set (the migration time for data saved by vc62, which has no azOnlyMigratedAt). */
function migrationTrashTime(data: Pick<AppData, 'trashed'>, codes: string[]): string | undefined {
  const ids = new Set(codes.includes('MAMO') ? ['magnificent-monsters'] : []);
  const hits = (data.trashed ?? []).filter((t) => ids.has(t.id) || codes.includes(t.id.toUpperCase()));
  return hits.map((t) => t.at).sort()[0];
}

/**
 * vc63: a seed card printed in a tracked set belongs in that set, not A-Z. When the set collection exists but does not
 * list the card yet (Justice Hunters is only partly loaded: 31 of 60 rows), add it there as a needed row, unless the
 * card is held anywhere already or the set removed it. Idempotent.
 */
function placeTrackedSeedRows<T extends Pick<AppData, 'collections'> & WithAzOnly>(data: T, codes: string[]): T {
  let collections = data.collections;
  for (const code of codes) {
    for (const seed of SEED_ROWS[code] ?? []) {
      const p = TRACKED_SET_PRINTINGS[seed.number.toUpperCase()];
      if (!p) continue;
      const held = collections.some((c) => c.cards.some((x) => nameKey(x.name) === nameKey(seed.name)));
      if (held) continue;
      const idx = collections.findIndex((c) => c.kind === 'set' && prefixOf(c.setCode) === p.setCode);
      if (idx < 0) continue;
      const set = collections[idx];
      const key = rowKey({ number: p.number, name: seed.name });
      if ((set.removed ?? []).some((r) => r.key === key)) continue;
      let id = set.id + ':azonly-' + p.number.toLowerCase();
      const ids = new Set(set.cards.map((c) => c.id));
      for (let i = 2; ids.has(id); i++) id = set.id + ':azonly-' + p.number.toLowerCase() + '-' + i;
      const row: Card = { id, number: p.number, name: seed.name, rarity: p.rarity, price: 0, owned: false, set: set.name };
      collections = collections.map((c, i) => (i === idx ? { ...c, cards: [...c.cards, row] } : c));
    }
  }
  return collections === data.collections ? data : { ...data, collections };
}

/**
 * vc63 (Beat vc62 blocker): the restored needed MAMO rows in A-Z must survive a sync with a copy written before the
 * migration. That old copy still carries the Dec 16 / Dec 19 A-Z tombstones for those rows, and the merge lets them
 * delete the restored rows. This runs after every load / import / sync (guardCollectionRows -> migrateAzOnlySets).
 *
 * A seed row comes back only when it is missing from A-Z, no collection holds the card, and its A-Z tombstone is not
 * newer than the migration (the MAMO set's trash time). A row the user deletes after the migration gets a newer
 * tombstone, so it stays deleted. Idempotent, never duplicates.
 */
function restoreAzOnlyRows<T extends Pick<AppData, 'collections' | 'trashed'> & WithAzOnly>(data: T, codes: string[]): T {
  const azIdx = data.collections.findIndex((c) => c.id === SPECIAL_BINDER_ID || isAzBinder(c));
  if (azIdx < 0) return data;
  const az = data.collections[azIdx];
  let azCards = az.cards;
  let azRemoved = az.removed ?? [];
  let changed = false;
  for (const code of codes) {
    const seeds = SEED_ROWS[code];
    if (!seeds) continue;
    // Migration proof + time: the A-Z-only set was moved to trash. Without that, nothing was migrated; leave A-Z alone.
    const gone = data.collections.some((c) => isAzOnlySet(c, [code]));
    if (gone) continue;
    const migratedAt = data.azOnlyMigratedAt ?? migrationTrashTime(data, [code]);
    if (!migratedAt) continue;
    for (const seed of seeds) {
      if (azCards.some((x) => nameKey(x.name) === nameKey(seed.name))) continue;
      if (data.collections.some((c) => c !== az && c.cards.some((x) => nameKey(x.name) === nameKey(seed.name)))) continue;
      const tracked = TRACKED_SET_PRINTINGS[seed.number.toUpperCase()];
      if (tracked && data.collections.some((c) => c.kind === 'set' && prefixOf(c.setCode) === tracked.setCode)) continue;
      const k = rowKey(seed);
      const tomb = azRemoved.find((r) => r.key === k);
      if (tomb && tomb.at > migratedAt) continue; // deleted by hand after the migration
      let id = az.id + ':azonly-' + seed.number.toLowerCase();
      const ids = new Set(azCards.map((c) => c.id));
      for (let i = 2; ids.has(id); i++) id = az.id + ':azonly-' + seed.number.toLowerCase() + '-' + i;
      const row: Card = { id, number: seed.number, name: seed.name, rarity: seed.rarity, price: seed.price ?? 0, owned: false };
      if (seed.set) row.set = seed.set;
      if (seed.note) row.note = seed.note;
      azCards = [...azCards, row];
      azRemoved = azRemoved.filter((r) => r.key !== k);
      changed = true;
    }
  }
  if (!changed) return data;
  return { ...data, collections: data.collections.map((c, i) => (i === azIdx ? { ...c, cards: azCards, removed: azRemoved } : c)) };
}
