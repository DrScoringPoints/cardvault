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

const cardMatchKey = (c: Card) => `${c.number.trim().toUpperCase()}\0${foldName(c.name)}`;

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
  // Index loaded set cards once in O(total set cards) instead of scanning every set card per A-Z row (which was O(N*M) and froze mobile on startup).
  const setIndex = new Map<string, { colIdx: number; cardIdx: number }>();
  for (let ci = 0; ci < data.collections.length; ci++) {
    const col = data.collections[ci];
    if (col.kind !== 'set' || !col.cards.length) continue;
    for (let ki = 0; ki < col.cards.length; ki++) {
      const k = cardMatchKey(col.cards[ki]);
      if (!setIndex.has(k)) setIndex.set(k, { colIdx: ci, cardIdx: ki });
    }
  }
  if (!setIndex.size) return { data, report };

  let cols: Collection[] | null = null;
  const mutCols = () => (cols ??= [...data.collections]);
  const updateSetCard = (colIdx: number, cardIdx: number, next: Card) => {
    const list = mutCols();
    const cur = list[colIdx];
    const cards = [...cur.cards];
    cards[cardIdx] = next;
    list[colIdx] = { ...cur, updatedAt: at, cards };
  };

  for (let azIdx = 0; azIdx < data.collections.length; azIdx++) {
    const az = (cols ?? data.collections)[azIdx];
    if (!isAzBinder(az)) continue;
    const gone = new Set<Card>();
    for (const row of az.cards) {
      const hit = setIndex.get(cardMatchKey(row));
      if (!hit) continue;
      const home = (cols ?? data.collections)[hit.colIdx];
      const target = home.cards[hit.cardIdx];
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
          // vc65: an A-Z cleanup keeps both rarities on purpose, so the row is not treated as stuck.
          const entry: ExtraOwned = { ownedPrinting: variant.id, updatedAt: at, keepBoth: true };
          for (const k of ['ownedEdition', 'condition', 'qty', 'basis', 'paid', 'addedAt'] as const) if (row[k] != null) (entry as unknown as Record<string, unknown>)[k] = row[k];
          const list = (target.extraOwned ?? []).filter((e) => !samePrintingId(e.ownedPrinting, variant.id));
          next = { ...target, extraOwned: [...list, entry] };
          note('moved');
          gone.add(row);
          updateSetCard(hit.colIdx, hit.cardIdx, next);
          continue;
        }
        const basis = target.basis != null || row.basis != null ? (target.basis ?? 0) + (row.basis ?? 0) : undefined;
        next = { ...target, qty: (target.qty ?? 1) + (row.qty ?? 1), ownedUpdatedAt: at, ...(basis != null ? { basis } : {}) };
        note('merged');
      }
      gone.add(row);
      updateSetCard(hit.colIdx, hit.cardIdx, next);
    }
    if (!gone.size) continue;
    const keys = new Set([...gone].map(rowKey));
    const list = mutCols();
    list[azIdx] = {
      ...az,
      updatedAt: at,
      cards: az.cards.filter((x) => !gone.has(x)),
      removed: [...(az.removed ?? []).filter((r) => !keys.has(r.key)), ...[...keys].map((key) => ({ key, at }))],
    };
  }
  return { data: cols && report.some((r) => r.action !== 'kept') ? { ...data, collections: cols } : data, report };
}


import { officialCodesOf } from './set-search';
import type { CardInfo } from './ygo';

export const SPECIAL_BINDER_ID = 'special-binder-a-z';

const codePrefixOf = (s: string | undefined) => (s ?? '').split('|')[0].trim().toUpperCase().split('-')[0];
const codeFullOf = (s: string | undefined) => (s ?? '').split('|')[0].trim().toUpperCase();

function effectiveNumber(c: Card): string {
  return c.owned && c.ownedPrinting && c.ownedPrinting.includes('-') ? codeFullOf(c.ownedPrinting) : c.number.trim().toUpperCase();
}

const MAIN_SET_CODE = /^[A-Z0-9]{2,5}-(?:[A-Z]{1,2})?\d{3}$/;
/** Promo codes sold alongside a set (e.g. PHHY-ENSP1) do not count as a main-set card. */
export const isMainSetCode = (code: string): boolean => MAIN_SET_CODE.test(code.trim().toUpperCase());

export interface MainSetHit {
  collection: Collection;
  number: string;
  owned: boolean;
}

/**
 * Checks whether a card belongs to any tracked main set (loaded rows, YGOPRODeck printings, or owned set rows).
 * Promo codes do not count. Personal binders are never treated as main sets.
 */
export function mainSetHolding(collections: Collection[], name: string, catalogPrintings: string[] = []): MainSetHit | null {
  const lower = name.trim().toLowerCase();
  const sets = collections.filter((c) => c.kind === 'set' && c.id !== SPECIAL_BINDER_ID);
  let ownedHit: MainSetHit | null = null;
  for (const col of sets) {
    const row = col.cards.find((c) => c.name.trim().toLowerCase() === lower);
    if (row) {
      if (!row.owned) return { collection: col, number: row.number.trim().toUpperCase(), owned: false };
      ownedHit ??= { collection: col, number: row.number.trim().toUpperCase(), owned: true };
    }
  }
  if (catalogPrintings.length) {
    const byPrefix = new Map<string, Collection>();
    for (const col of sets) {
      for (const code of officialCodesOf(col)) {
        const p = codePrefixOf(code);
        if (p && !byPrefix.has(p)) byPrefix.set(p, col);
      }
    }
    for (const sc of catalogPrintings) {
      if (!isMainSetCode(sc)) continue;
      const col = byPrefix.get(codePrefixOf(sc));
      if (col && !col.cards.some((c) => c.name.trim().toLowerCase() === lower && c.owned)) {
        return { collection: col, number: sc.trim().toUpperCase(), owned: false };
      }
    }
  }
  return ownedHit;
}

export function catalogCodeMap(infos: Iterable<CardInfo | null | undefined>): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const info of infos) {
    if (info?.name) {
      map.set(
        info.name.trim().toLowerCase(),
        info.printings.map((p) => (p.setCode ?? '').trim().toUpperCase()).filter(Boolean),
      );
    }
  }
  return map;
}

export function unownedAzNames(collections: Collection[]): string[] {
  const az = collections.find((c) => c.id === SPECIAL_BINDER_ID);
  return [...new Set((az?.cards ?? []).filter((c) => !c.owned).map((c) => c.name.trim()))];
}

function trackedSetInfo(collections: Collection[]): { codes: Set<string>; names: Set<string> } {
  const codes = new Set<string>();
  const names = new Set<string>();
  for (const col of collections) {
    if (col.kind === 'set' && col.id !== SPECIAL_BINDER_ID) {
      for (const code of officialCodesOf(col)) codes.add(codePrefixOf(code));
      for (const card of col.cards) names.add(card.name.trim().toLowerCase());
    }
  }
  codes.delete('');
  return { codes, names };
}

function catalogMatchesTracked(catalog: Map<string, string[]> | undefined, name: string, trackedCodes: Set<string>): boolean {
  const list = catalog?.get(name.trim().toLowerCase());
  return Boolean(list && list.some((c) => isMainSetCode(c) && trackedCodes.has(codePrefixOf(c))));
}

/**
 * Launch cleanup for Special Binder (special-binder-a-z): drops unowned duplicate rows whose card belongs to
 * any tracked main set (by set code prefix, loaded set rows, or YGOPRODeck printings). Untracked-only cards
 * (like RA04-only) stay in Special Binder, and Personal Binders are untouched.
 */
export function foldAz<T extends Pick<AppData, 'collections'>>(data: T, at = new Date().toISOString(), catalog?: Map<string, string[]>): T {
  const azIdx = data.collections.findIndex((c) => c.id === SPECIAL_BINDER_ID);
  if (azIdx < 0) return data;
  const az = data.collections[azIdx];
  if (!az.cards.length) return data;
  const tracked = trackedSetInfo(data.collections);
  if (!tracked.codes.size && !tracked.names.size) return data;

  const kept: Card[] = [];
  const dropped: Array<{ key: string; at: string }> = [];
  for (const card of az.cards) {
    const isUnownedDup = !card.owned && (
      tracked.codes.has(codePrefixOf(effectiveNumber(card))) ||
      tracked.names.has(card.name.trim().toLowerCase()) ||
      catalogMatchesTracked(catalog, card.name, tracked.codes)
    );
    if (isUnownedDup) {
      dropped.push({ key: rowKey(card), at: card.ownedUpdatedAt && card.ownedUpdatedAt > at ? card.ownedUpdatedAt : at });
    } else {
      kept.push(card);
    }
  }
  if (kept.length === az.cards.length) return data;
  const removedMap = new Map((az.removed ?? []).map((r) => [r.key, r.at]));
  for (const d of dropped) {
    const prev = removedMap.get(d.key);
    if (!prev || prev < d.at) removedMap.set(d.key, d.at);
  }
  const collections = data.collections.map((c, idx) =>
    idx !== azIdx
      ? c
      : { ...c, cards: kept, removed: [...removedMap].map(([key, removedAt]) => ({ key, at: removedAt })), updatedAt: at },
  );
  return { ...data, collections };
}

const azNameKey = (c: Card) => foldName(c.name.replace(/\s*\((?:extended art|alternate art|alt art)\)\s*$/i, '').trim());

/**
 * vc59 cleanup (Devin: "the special binder adding twice when one should be sufficient"): before the fix, marking a
 * printing of a card that already had an unowned Special Binder (A-Z) row listed under another printing added a second,
 * owned A-Z row (Spirit with Eyes of Blue: "needed" SDWD-EN033 row + owned MP25-EN049 card-page row).
 * For each A-Z card name with exactly one owned row and one or more unowned rows, the owned copy's mark (printing,
 * rarity, set, edition, condition, copies, paid, basis, date) moves onto the unowned row, which keeps its own id, set
 * number and binder spot, and the extra owned row goes with a removal note so a sync does not bring it back.
 * Skipped (nothing changes) when a name has two or more owned rows, or the owned row carries extra owned rarities,
 * so no owned data is ever dropped. Only Special Binder (A-Z) is touched; nothing moves between collections.
 * Idempotent: after one pass no name has both an owned and an unowned row.
 */
export function mergeAzDuplicateRows<T extends Pick<AppData, 'collections'>>(data: T, at = new Date().toISOString()): T {
  let cols: Collection[] | null = null;
  data.collections.forEach((az, azIdx) => {
    if (az.id !== SPECIAL_BINDER_ID && !isAzBinder(az)) return;
    const groups = new Map<string, Card[]>();
    for (const c of az.cards) {
      const k = azNameKey(c);
      if (!k) continue;
      groups.set(k, [...(groups.get(k) ?? []), c]);
    }
    const replace = new Map<Card, Card>();
    const gone = new Set<Card>();
    for (const rows of groups.values()) {
      const owned = rows.filter((c) => rowAnyOwned(c));
      const unowned = rows.filter((c) => !rowAnyOwned(c));
      if (owned.length !== 1 || !unowned.length) continue;
      const src = owned[0];
      if (!src.owned || (src.extraOwned ?? []).some((e) => !e.deleted)) continue;
      const keep = unowned.find((c) => c.page != null) ?? unowned[0];
      const merged: Card = { ...keep, ...pickOwned(src), owned: true };
      for (const k of ['set', 'printings'] as const) {
        if (src[k] != null) (merged as unknown as Record<string, unknown>)[k] = src[k];
      }
      merged.ownedUpdatedAt = src.ownedUpdatedAt && src.ownedUpdatedAt > at ? src.ownedUpdatedAt : at;
      merged.addedAt = src.addedAt ?? keep.addedAt;
      replace.set(keep, merged);
      gone.add(src);
      for (const u of unowned) if (u !== keep) gone.add(u);
    }
    if (!gone.size) return;
    // Never note a removal for a key a surviving row still uses (same number + name), or the survivor would vanish on sync.
    const surviving = new Set(az.cards.filter((c) => !gone.has(c)).map(rowKey));
    const keys = new Set([...gone].map(rowKey).filter((k) => !surviving.has(k)));
    const stamp = [...gone].reduce((m, c) => (c.ownedUpdatedAt && c.ownedUpdatedAt > m ? c.ownedUpdatedAt : m), at);
    const removedMap = new Map((az.removed ?? []).map((r) => [r.key, r.at]));
    for (const key of keys) {
      const prev = removedMap.get(key);
      if (!prev || prev < stamp) removedMap.set(key, stamp);
    }
    cols ??= [...data.collections];
    cols[azIdx] = {
      ...az,
      updatedAt: at,
      cards: az.cards.filter((c) => !gone.has(c)).map((c) => replace.get(c) ?? c),
      removed: [...removedMap].map(([key, t]) => ({ key, at: t })),
    };
  });
  return cols ? { ...data, collections: cols } : data;
}
