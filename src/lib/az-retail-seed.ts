/**
 * vc67: 279 English retail cards that had no checkbox anywhere in CardVault (never printed in a tracked set, not in
 * Special Binder (A-Z) or any other collection) are added to Special Binder (A-Z) as needed rows.
 * Left out: Japanese/OCG-only cards, tournament/prize/participation-only cards, tokens and Skill Cards, cards whose
 * debut is Duel Terminal, and rows removed from A-Z before (the Dec 16 2026 booster Special Edition cleanup).
 *
 * Runs on every load / import / sync (guardCollectionRows), like the MAMO A-Z rows:
 * - First run (no azRetailSeededAt): a seed row is added only when its folded base name is not in A-Z, no other
 *   collection holds it, and A-Z has no removal record for that name. Then azRetailSeededAt is stamped.
 * - Later runs: a seed row that is missing comes back only when no collection holds it and its A-Z removal record is
 *   not newer than azRetailSeededAt, so a row deleted by hand after the seeding stays deleted, while a sync with a
 *   copy written before the seeding cannot drop it.
 * New rows go after the last used A-Z binder slot, so existing pockets do not move. Idempotent, never duplicates.
 */
import type { AppData, Card } from './types';
import { SPECIAL_BINDER_ID, isAzBinder } from './binder-dedupe';
import { foldName } from './name-search';
import { baseCardName } from './search-popup';
import seedRows from '../data/az-retail-missing-rows.json';

export interface AzRetailSeedRow { number: string; name: string; rarity: string; price?: number; set?: string; note?: string }
export const AZ_RETAIL_SEED_ROWS = seedRows as AzRetailSeedRow[];

type WithSeed = { azRetailSeededAt?: string };

const nameKey = (n: string | undefined) => foldName(baseCardName(n ?? ''));
/** Name part of an A-Z removal key ("sdk-041|lord of d."). */
const removedNameKey = (key: string) => nameKey(key.slice(key.indexOf('|') + 1));
const SLOTS_PER_PAGE = 9;

export function seedAzRetailRows<T extends Pick<AppData, 'collections'> & WithSeed>(data: T, at = new Date().toISOString()): T {
  const azIdx = data.collections.findIndex((c) => c.id === SPECIAL_BINDER_ID || isAzBinder(c));
  if (azIdx < 0) return data;
  const az = data.collections[azIdx];
  const seededAt = data.azRetailSeededAt;
  const firstRun = !seededAt;

  const azNames = new Set(az.cards.map((c) => nameKey(c.name)));
  const elsewhere = new Set<string>();
  for (const c of data.collections) {
    if (c === az) continue;
    for (const x of c.cards) elsewhere.add(nameKey(x.name));
  }
  // Latest removal time per card name in A-Z.
  const removedAt = new Map<string, string>();
  for (const r of az.removed ?? []) {
    const k = removedNameKey(r.key);
    const prev = removedAt.get(k);
    if (!prev || r.at > prev) removedAt.set(k, r.at);
  }

  const usedIds = new Set(az.cards.map((c) => c.id));
  const freshId = (base: string) => { let id = base; let i = 2; while (usedIds.has(id)) id = base + '-' + i++; usedIds.add(id); return id; };
  let lastSlot = 0;
  for (const c of az.cards) {
    if (typeof c.page === 'number' && typeof c.slot === 'number' && c.page >= 1 && c.slot >= 1) {
      lastSlot = Math.max(lastSlot, (c.page - 1) * SLOTS_PER_PAGE + c.slot);
    }
  }

  const added: Card[] = [];
  const seen = new Set<string>();
  for (const seed of AZ_RETAIL_SEED_ROWS) {
    const k = nameKey(seed.name);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (azNames.has(k) || elsewhere.has(k)) continue;
    const tomb = removedAt.get(k);
    if (tomb && (firstRun || tomb > seededAt!)) continue;
    lastSlot += 1;
    const row: Card = {
      id: freshId(az.id + ':azclassic-' + seed.number.toLowerCase()),
      number: seed.number,
      name: seed.name,
      rarity: seed.rarity,
      price: seed.price ?? 0,
      owned: false,
      page: Math.floor((lastSlot - 1) / SLOTS_PER_PAGE) + 1,
      slot: ((lastSlot - 1) % SLOTS_PER_PAGE) + 1,
    };
    if (seed.set) { row.set = seed.set; row.group = seed.set; }
    if (seed.note) row.note = seed.note;
    added.push(row);
  }

  if (!added.length && !firstRun) return data;
  const azRemoved = (az.removed ?? []).filter((r) => !added.some((a) => nameKey(a.name) === removedNameKey(r.key) && r.at <= (seededAt ?? at)));
  const nextAz = added.length
    ? { ...az, cards: [...az.cards, ...added], removed: azRemoved, updatedAt: at }
    : az;
  return {
    ...data,
    collections: added.length ? data.collections.map((c, i) => (i === azIdx ? nextAz : c)) : data.collections,
    azRetailSeededAt: seededAt ?? at,
  };
}
