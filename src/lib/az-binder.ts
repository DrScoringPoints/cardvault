import type { AppData, Card, Collection, OwnedCopy } from './types';
import { OWNED_FIELDS } from './types';
import { rowKey } from './row-identity';
import { samePrintingId } from './rarity';

/**
 * Special Binder (A-Z) rules.
 *
 * 1. "If a card is in a separate collection it shouldnt be in A to Z" (Devin, Dec 9 2026). A separate collection is a
 *    started set collection (at least one owned row) whose set code is the card's code prefix: the owned printing's
 *    code for an owned row, the listed number for an unowned one.
 *    - Unowned A-Z rows for such a set leave A-Z (the set page lists them).
 *    - Owned A-Z rows move into that set's row. Nothing is dropped: if the set row is unowned it takes every owned
 *      field; if it is already owned (same rarity or not) the A-Z copy becomes an extra copy with its own paid price,
 *      condition, edition, quantity, basis, add date and binder slot (Beat 1.0.5.8 fix-first #4).
 *    Removed rows get a tombstone so an older synced copy can't bring them back, and every fold is idempotent.
 * 2. Order: owned cards first in the order they were got (a new card goes at the end of the owned part, so nothing
 *    is resleeved); unowned cards after, grouped by set (A-Z) and sorted by name (A-Z) for shopping.
 *
 * Everything here is one pass with Map lookups: the 1.0.5.8 launch freeze (27-63 s) came from per-row scans.
 */

export const AZ_ID = 'special-binder-a-z';

const prefixOf = (code: string | undefined) => (code ?? '').split('|')[0].trim().toUpperCase().split('-')[0];
const codeOf = (printing: string | undefined) => (printing ?? '').split('|')[0].trim().toUpperCase();
const rarityOfId = (printing: string | undefined) => {
  const i = (printing ?? '').indexOf('|');
  return i < 0 ? '' : printing!.slice(i + 1);
};

/** The set code an A-Z row belongs to: its owned printing's code when owned, else its listed number. */
function homeCode(card: Card): string {
  return card.owned && card.ownedPrinting && card.ownedPrinting.includes('-') ? codeOf(card.ownedPrinting) : card.number.trim().toUpperCase();
}

/** Started set collections by set-code prefix. */
export function startedSetsByPrefix(cols: Collection[]): Map<string, Collection> {
  const out = new Map<string, Collection>();
  for (const c of cols) {
    if (c.kind !== 'set' || !c.setCode || c.id === AZ_ID) continue;
    if (!c.cards.some((x) => x.owned)) continue;
    out.set(prefixOf(c.setCode), c);
  }
  return out;
}

function copyFrom(az: Card, key: string): OwnedCopy {
  const printing = az.ownedPrinting && az.ownedPrinting.includes('|') ? az.ownedPrinting : `${homeCode(az)}|${(az.rarity ?? '').toLowerCase()}`;
  const copy: OwnedCopy = { printing, number: homeCode(az), rarity: az.ownedPrinting ? titleRarity(rarityOfId(az.ownedPrinting), az.rarity) : az.rarity, from: key };
  if (az.ownedEdition) copy.edition = az.ownedEdition;
  if (az.condition) copy.condition = az.condition;
  if (az.qty != null && az.qty > 1) copy.qty = az.qty;
  if (az.paid != null) copy.paid = az.paid;
  if (az.basis != null) copy.basis = az.basis;
  if (az.addedAt) copy.addedAt = az.addedAt;
  if (az.ownedUpdatedAt) copy.ownedUpdatedAt = az.ownedUpdatedAt;
  if (az.page != null) copy.page = az.page;
  if (az.slot != null) copy.slot = az.slot;
  if (az.slotUpdatedAt) copy.slotUpdatedAt = az.slotUpdatedAt;
  return copy;
}

/** "ultra rare" from a printing id, shown with the row's own casing when they are the same rarity. */
function titleRarity(fromId: string, rowRarity: string): string {
  if (!fromId) return rowRarity;
  if (fromId.toLowerCase() === (rowRarity ?? '').toLowerCase()) return rowRarity;
  return fromId.replace(/\b\w/g, (m) => m.toUpperCase());
}

/** Merge one owned A-Z row into a set collection's cards (returns a new array). Never drops a field. */
export function mergeAzRowIntoSet(cards: Card[], az: Card, setCol: Collection, ts: string): Card[] {
  const key = `a-z|${rowKey(az)}`;
  const code = homeCode(az);
  const name = az.name.trim().toLowerCase();
  const i = cards.findIndex((c) => c.number.trim().toUpperCase() === code && c.name.trim().toLowerCase() === name);
  const already = (c: Card) => (c.extraOwned ?? []).some((x) => x.from === key);
  if (i < 0) {
    // The set list is compacted (only owned rows are synced): add the row; a set reload pairs it by code + name.
    const row: Card = {
      id: `${setCol.id}:az-${rowKey(az).replace(/[^a-z0-9]+/g, '-')}`,
      number: code,
      name: az.name,
      rarity: az.ownedPrinting ? titleRarity(rarityOfId(az.ownedPrinting), az.rarity) : az.rarity,
      price: az.price,
      owned: true,
      set: setCol.name,
    };
    for (const f of OWNED_FIELDS) if (az[f] !== undefined) (row as unknown as Record<string, unknown>)[f] = az[f];
    if (az.page != null) { row.page = az.page; row.slot = az.slot; row.slotUpdatedAt = az.slotUpdatedAt; }
    row.ownedUpdatedAt = az.ownedUpdatedAt ?? ts;
    return [...cards, row];
  }
  const cur = cards[i];
  if (already(cur)) return cards;
  let next: Card;
  if (!cur.owned) {
    // The set row takes the A-Z copy as its main copy, every owned field included.
    next = { ...cur };
    for (const f of OWNED_FIELDS) if (az[f] !== undefined) (next as unknown as Record<string, unknown>)[f] = az[f];
    // An unowned set row's slot is only a position in its own list; the A-Z copy's binder slot is where the card
    // really sits, so it wins. With no A-Z slot, the set row keeps its own.
    if (az.page != null) { next.page = az.page; next.slot = az.slot; next.slotUpdatedAt = az.slotUpdatedAt ?? ts; }
    next.owned = true;
    next.ownedUpdatedAt = later(az.ownedUpdatedAt, cur.ownedUpdatedAt) ?? ts;
    next.extraOwned = [...(cur.extraOwned ?? []), ...(az.extraOwned ?? [])];
    if (!next.extraOwned.length) next.extraOwned = undefined;
  } else {
    // Already owned here (same rarity or another): keep both copies, each with its own fields.
    const copy = copyFrom(az, key);
    if (cur.ownedPrinting && samePrintingId(cur.ownedPrinting, copy.printing) && sameCopy(cur, copy)) return cards; // same physical copy synced twice
    next = { ...cur, extraOwned: [...(cur.extraOwned ?? []), copy, ...(az.extraOwned ?? [])], ownedUpdatedAt: later(cur.ownedUpdatedAt, az.ownedUpdatedAt) ?? ts };
  }
  const out = cards.slice();
  out[i] = next;
  return out;
}

/** The set row already is this copy (same add date and same owned fields): a re-fold of the same card. */
function sameCopy(cur: Card, copy: OwnedCopy): boolean {
  return !!cur.addedAt && cur.addedAt === copy.addedAt && (cur.ownedEdition ?? 'unl') === (copy.edition ?? 'unl')
    && (cur.condition ?? 'NM') === (copy.condition ?? 'NM') && (cur.qty ?? 1) === (copy.qty ?? 1) && cur.paid === copy.paid;
}

const later = (a?: string, b?: string) => (a && b ? (a >= b ? a : b) : a || b);

/**
 * Apply rule 1 to the whole document. Returns the same object when nothing changes, so it is cheap to run on
 * every load, import and sync merge.
 */
export function foldAzIntoSets<T extends Pick<AppData, 'collections'>>(data: T, ts = new Date().toISOString()): T {
  const azIdx = data.collections.findIndex((c) => c.id === AZ_ID);
  if (azIdx < 0) return data;
  const az = data.collections[azIdx];
  const sets = startedSetsByPrefix(data.collections);
  if (!sets.size || !az.cards.length) return data;
  const keep: Card[] = [];
  const tomb: { key: string; at: string }[] = [];
  const intoSet = new Map<string, Card[]>(); // set id -> owned A-Z rows to merge
  for (const c of az.cards) {
    const set = sets.get(prefixOf(homeCode(c)));
    if (!set) { keep.push(c); continue; }
    tomb.push({ key: rowKey(c), at: later(c.ownedUpdatedAt, ts)! });
    if (c.owned) intoSet.set(set.id, [...(intoSet.get(set.id) ?? []), c]);
  }
  if (keep.length === az.cards.length) return data;
  const removed = new Map((az.removed ?? []).map((r) => [r.key, r.at]));
  for (const t of tomb) if (!removed.has(t.key) || removed.get(t.key)! < t.at) removed.set(t.key, t.at);
  const collections = data.collections.map((c, i) => {
    if (i === azIdx) return { ...c, cards: keep, removed: [...removed].map(([key, at]) => ({ key, at })), updatedAt: ts };
    const rows = intoSet.get(c.id);
    if (!rows) return c;
    let cards = c.cards;
    for (const r of rows) cards = mergeAzRowIntoSet(cards, r, c, ts);
    return cards === c.cards ? c : { ...c, cards, updatedAt: ts };
  });
  return { ...data, collections };
}

const ownedAt = (c: Card) => c.addedAt || c.ownedUpdatedAt || '';

/** Rule 2 display order for A-Z rows (stable; does not move binder slots). */
export function azOrder<T extends { card: Card; idx: number }>(items: T[]): T[] {
  const owned = items.filter((x) => x.card.owned);
  const not = items.filter((x) => !x.card.owned);
  owned.sort((a, b) => {
    const ta = ownedAt(a.card), tb = ownedAt(b.card);
    if (ta && tb && ta !== tb) return ta < tb ? -1 : 1;
    if (!!ta !== !!tb) return ta ? 1 : -1; // undated (older) cards first
    const pa = (a.card.page ?? 1e9) * 100 + (a.card.slot ?? 0), pb = (b.card.page ?? 1e9) * 100 + (b.card.slot ?? 0);
    return pa - pb || a.idx - b.idx;
  });
  const setName = (c: Card) => (c.set || prefixOf(c.number) || '').toLowerCase();
  not.sort((a, b) => setName(a.card).localeCompare(setName(b.card)) || a.card.name.localeCompare(b.card.name) || a.idx - b.idx);
  return [...owned, ...not];
}
