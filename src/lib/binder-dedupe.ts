import type { AppData, Card, Collection, ExtraOwned } from './types';
import { pickOwned, rowAnyOwned } from './types';
import { foldName } from './name-search';
import { canonicalRarity, samePrintingId } from './rarity';
import { setRarityVariants, ygoPrintingId } from './printings';
import { rowKey } from './row-identity';

/** What the A-Z rule did to one row. */
export interface AzDrop {
  name: string;
  number: string;
  rarity: string;
  /** dropped: an unowned row removed. moved: an owned row's mark moved to the set row. merged: copies added to a set row already owned as that rarity. kept: an owned row left where it is (no clear home). */
  action: 'dropped' | 'moved' | 'merged' | 'kept';
  set: string;
}

/** The "Special Binder (A-Z)" catch-all binder. Other binders (a personal binder) are the user's own lists and are left alone. */
export const isAzBinder = (col: Collection): boolean => col.kind === 'binder' && /\bA\s*[-–—]\s*Z\b/i.test(col.name);

const sameCard = (a: Card, b: Card) => a.number.trim().toUpperCase() === b.number.trim().toUpperCase() && foldName(a.name) === foldName(b.name);

/**
 * A card that belongs to a set/pack collection (Valiant Smashers VASM-EN008) is not also kept in the A-Z binder.
 * An A-Z row goes when a loaded set collection has a row with the same set number and card name.
 * Nothing owned is lost: an owned row's mark (rarity, 1st Ed, condition, copies, paid, date) moves to that set row when it is
 * not owned, or its copies are added when the set row is owned as the same rarity. If the rarity has no clear match, or the set row
 * is owned as another rarity, the A-Z row stays. Removed rows get a removal note so a sync does not bring them back.
 */
export function dropAzRowsInSets<T extends Pick<AppData, 'collections'>>(data: T, at = new Date().toISOString()): { data: T; report: AzDrop[] } {
  const report: AzDrop[] = [];
  if (!data.collections.some(isAzBinder)) return { data, report };
  let cols = data.collections;
  const setCols = () => cols.filter((c) => c.kind === 'set' && c.cards.length);
  for (const az of data.collections.filter(isAzBinder)) {
    const gone = new Set<Card>();
    for (const row of az.cards) {
      const home = setCols().find((s) => s.cards.some((c) => sameCard(c, row)));
      if (!home) continue;
      const target = home.cards.find((c) => sameCard(c, row))!;
      const note = (action: AzDrop['action']) => report.push({ name: row.name, number: row.number, rarity: row.rarity, action, set: home.name });
      if (!rowAnyOwned(row)) { gone.add(row); note('dropped'); continue; }

      const saved = (row.ownedPrinting ?? '').trim();
      const id = saved.includes('|') && saved.slice(0, saved.indexOf('|')).toUpperCase() === row.number.trim().toUpperCase()
        ? saved : ygoPrintingId(row.number, canonicalRarity(row.number, row.rarity));
      const variant = setRarityVariants(target).find((v) => samePrintingId(v.id, id));
      if (!variant) { note('kept'); continue; }
      let next: Card | undefined;
      if (!target.owned) {
        // The binder spot (page/slot) comes along when the set row has none, so a placed copy is not lost.
        const spot = target.page == null && row.page != null ? { page: row.page, slot: row.slot, slotUpdatedAt: row.slotUpdatedAt } : {};
        next = { ...target, ...spot, ...pickOwned(row), owned: true, ownedPrinting: variant.id, ownedUpdatedAt: at };
        note('moved');
      } else {
        const has = setRarityVariants(target).find((v) => samePrintingId(v.id, target.ownedPrinting ?? ygoPrintingId(target.number, target.rarity)));
        if (!has || !samePrintingId(has.id, variant.id)) {
          // Owned in the set as another rarity: it becomes one more owned rarity of that set row (1.0.5.8), fields kept.
          const entry: ExtraOwned = { ownedPrinting: variant.id, updatedAt: at };
          for (const k of ['ownedEdition', 'condition', 'qty', 'basis', 'paid', 'addedAt'] as const) if (row[k] != null) (entry as unknown as Record<string, unknown>)[k] = row[k];
          const list = (target.extraOwned ?? []).filter((e) => !samePrintingId(e.ownedPrinting, variant.id));
          next = { ...target, extraOwned: [...list, entry] };
          note('moved');
          gone.add(row);
          cols = cols.map((c) => (c === home ? { ...c, updatedAt: at, cards: c.cards.map((x) => (x === target ? next! : x)) } : c));
          continue;
        }
        const basis = target.basis != null || row.basis != null ? (target.basis ?? 0) + (row.basis ?? 0) : undefined;
        next = { ...target, qty: (target.qty ?? 1) + (row.qty ?? 1), ownedUpdatedAt: at, ...(basis != null ? { basis } : {}) };
        note('merged');
      }
      gone.add(row);
      cols = cols.map((c) => (c === home ? { ...c, updatedAt: at, cards: c.cards.map((x) => (x === target ? next! : x)) } : c));
    }
    if (!gone.size) continue;
    const keys = new Set([...gone].map(rowKey));
    cols = cols.map((c) => (c.id !== az.id ? c : {
      ...c,
      updatedAt: at,
      cards: c.cards.filter((x) => !gone.has(x)),
      removed: [...(c.removed ?? []).filter((r) => !keys.has(r.key)), ...[...keys].map((key) => ({ key, at }))],
    }));
  }
  return { data: report.some((r) => r.action !== 'kept') ? { ...data, collections: cols } : data, report };
}
