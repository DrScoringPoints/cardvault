import type { Card, Collection, ExtraOwned } from './types';
import { canonicalRarity } from './rarity';
import { usesSetRarityChoice } from './printings';

/**
 * vc57 (Devin: "if I go to MAMS it has my extended art but it treats like a different version. So I have 2 MAMS-007"):
 * his sheet lists Extended Art cards as their own row named "<card> (extended art)" with the same set code as the
 * regular card. A set-list reload keeps that saved row next to the catalog row, so MAMS showed MAMS-EN007 and
 * MAMS-EN009 twice (103/133). In a standard numbered set each set code + card is ONE slot: duplicates are merged,
 * never dropping an owned copy, printing, qty, condition, edition, paid, basis, date or extraOwned entry.
 * Personal Binder, Special Binder (A-Z) and name-based family collections are never touched.
 */

const ART_SUFFIX = /\s*\((?:extended art|alternate art|alt art)\)\s*$/i;
export const baseNameOf = (name: string | undefined) => (name ?? '').replace(ART_SUFFIX, '').trim();
const hasArtSuffix = (name: string | undefined) => ART_SUFFIX.test(name ?? '');
const codeOf = (n: string | undefined) => (n ?? '').trim().toUpperCase();
const foldName = (n: string | undefined) => baseNameOf(n).toLowerCase().replace(/\s+/g, ' ');

/** The printing id a row's own owned tick refers to. */
function rowPrintingId(c: Row): string {
  const saved = (c.ownedPrinting ?? '').trim();
  const bar = saved.indexOf('|');
  if (bar > 0 && codeOf(saved.slice(0, bar)) === codeOf(c.number)) return saved;
  let rar = canonicalRarity(c.number, c.rarity);
  // A sheet row "<card> (extended art)" whose code also has a regular card of that rarity is the Extended Art printing.
  if (hasArtSuffix(c.name) && !/art\)\s*$/i.test(rar) && c.regularTwin) rar = rar + ' (Extended Art)';
  return codeOf(c.number) + '|' + rar.toLowerCase();
}

type Row = Card & { regularTwin?: boolean };

const printingKeyOf = (id: string) => {
  const bar = id.indexOf('|');
  return bar < 0 ? id.toLowerCase() : codeOf(id.slice(0, bar)) + '|' + canonicalRarity(id.slice(0, bar), id.slice(bar + 1)).toLowerCase();
};

function extraFromRow(c: Card, at: string): ExtraOwned {
  const e: ExtraOwned = { ownedPrinting: rowPrintingId(c), updatedAt: c.ownedUpdatedAt ?? at };
  for (const k of ['ownedEdition', 'condition', 'qty', 'basis', 'paid', 'addedAt'] as const) if (c[k] != null) (e as unknown as Record<string, unknown>)[k] = c[k];
  return e;
}

function mergeGroup(group: Card[], at: string): Card {
  // Keep the catalog row (plain name) as the slot when there is one, else the first row, renamed to the plain name.
  const base = group.find((c) => !hasArtSuffix(c.name)) ?? group[0];
  const ownedRows = group.filter((c) => c.owned);
  // Primary owned printing: an owned Extended Art row first (so the slot shows his extended art), else the first owned row.
  const primary = ownedRows.find((c) => /extended art/i.test(c.ownedPrinting ?? '') || hasArtSuffix(c.name) || /extended art/i.test(c.rarity ?? '')) ?? ownedRows[0];
  let next: Card = { ...base, name: baseNameOf(base.name) || base.name };
  const extras: ExtraOwned[] = [];
  const pushExtra = (e: ExtraOwned) => {
    const k = printingKeyOf(e.ownedPrinting);
    const i = extras.findIndex((x) => printingKeyOf(x.ownedPrinting) === k);
    if (i < 0) extras.push(e);
    else if (extras[i].deleted && !e.deleted) extras[i] = e;
  };
  if (primary) {
    for (const k of ['owned', 'ownedUpdatedAt', 'ownedEdition', 'condition', 'qty', 'basis', 'paid', 'addedAt'] as const) {
      if (primary[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = primary[k];
      else delete (next as unknown as Record<string, unknown>)[k];
    }
    next.owned = true;
    next.ownedPrinting = rowPrintingId(primary);
    if (primary.rarity && primary !== base && !hasArtSuffix(primary.name)) next.rarity = primary.rarity;
  }
  const primaryKey = primary ? printingKeyOf(rowPrintingId(primary)) : '';
  for (const c of group) {
    for (const e of c.extraOwned ?? []) {
      if (primary && !e.deleted && printingKeyOf(e.ownedPrinting) === primaryKey) {
        // Same printing already the primary: keep the larger copy count.
        if ((e.qty ?? 1) > (next.qty ?? 1)) next.qty = e.qty;
        continue;
      }
      pushExtra({ ...e });
    }
    if (!c.owned || c === primary) continue;
    const k = printingKeyOf(rowPrintingId(c));
    if (primary && k === primaryKey) {
      if ((c.qty ?? 1) > (next.qty ?? 1)) next.qty = c.qty;
      continue;
    }
    pushExtra(extraFromRow(c, at));
  }
  // Keep the binder spot if the kept row has none.
  if (next.page == null) {
    const spotted = group.find((c) => c.page != null);
    if (spotted) { next.page = spotted.page; next.slot = spotted.slot; if (spotted.slotUpdatedAt) next.slotUpdatedAt = spotted.slotUpdatedAt; }
  }
  if (!next.note) { const n = group.find((c) => c.note); if (n) next.note = n.note; }
  const kept = extras.filter((e) => !(primary && !e.deleted && printingKeyOf(e.ownedPrinting) === primaryKey));
  if (kept.length) next.extraOwned = kept;
  else if (next.extraOwned) delete next.extraOwned;
  return next;
}

/** Merge duplicate same-code rows of the same card inside one standard set collection. Returns the same object when nothing changed. */
export function dedupeSetCodeRows(col: Collection, at = new Date().toISOString()): Collection {
  if (!usesSetRarityChoice(col) || col.cards.length < 2) return col;
  const groups = new Map<string, number[]>();
  col.cards.forEach((c, i) => {
    if (!c.number) return;
    const k = codeOf(c.number) + '|' + foldName(c.name);
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  const dupIdx = new Set<number>();
  for (const idxs of groups.values()) if (idxs.length > 1) for (const i of idxs) dupIdx.add(i);
  if (!dupIdx.size) return col;
  // Mark extended-art rows whose code also has a plain-named row of the same card (split Extended Art printing).
  const plainCodes = new Set(col.cards.filter((c) => !hasArtSuffix(c.name)).map((c) => codeOf(c.number) + '|' + foldName(c.name)));
  const cards: Card[] = [];
  const done = new Set<string>();
  col.cards.forEach((c, i) => {
    if (!dupIdx.has(i)) { cards.push(c); return; }
    const k = codeOf(c.number) + '|' + foldName(c.name);
    if (done.has(k)) return;
    done.add(k);
    const group = groups.get(k)!.map((j) => {
      const row = col.cards[j] as Row;
      return hasArtSuffix(row.name) && plainCodes.has(k) ? ({ ...row, regularTwin: true } as Row) : row;
    });
    const merged = mergeGroup(group, at) as Row;
    if (merged.regularTwin) delete merged.regularTwin;
    cards.push(merged);
  });
  return { ...col, cards };
}

/** Apply the duplicate set-code merge to every standard set. Returns the same object when nothing changed. */
export function dedupeSetCollections<T extends { collections: Collection[] }>(data: T, at = new Date().toISOString()): T {
  let changed = false;
  const collections = data.collections.map((c) => {
    const next = dedupeSetCodeRows(c, at);
    if (next !== c) changed = true;
    return next;
  });
  return changed ? { ...data, collections } : data;
}
