import { dropAzRowsInSets, mergeAzDuplicateRows } from './binder-dedupe';
import { isAzOnlyCatalogSet, migrateAzOnlySets } from './az-only-sets';
import { seedAzRetailRows } from './az-retail-seed';
import { baseNameOf, dedupeSetCodeRows, dedupeSetCollections } from './set-code-dedupe';
import { pickOwned } from './types';
import curated from '../data/booster-sets.json';
import { slug } from './importer';
import type { AppData, Card, CardPrinting, Collection, ExtraOwned } from './types';
import { dbGet, dbSet } from './db';
import { familyForCollection, isAbsorbedAlias, isAnniversarySetName, numberMatchesSpec, numberSuffix, parseSetNumber } from './reprint-editions';
import { getCardsets, type CardInfo, type TcgSet } from './ygo';
import { ygoPrintingId } from './printings';
import { repairRowRarities } from './extra-owned';
import { canonicalRarity, samePrintingId } from './rarity';

const rarityKey = (r: string) => r.toLowerCase().replace(/[^a-z]/g, '');

export type Series = 'main' | 'side';

type CuratedRow = { code: string; name: string; aka?: string };
const lists = curated as { main: CuratedRow[]; side: CuratedRow[]; exclude?: CuratedRow[] };

export const normSetName = (s: string) =>
  s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();

const byName = new Map<string, Series>();
for (const [series, rows] of [['main', lists.main], ['side', lists.side]] as const) {
  for (const row of rows) {
    byName.set(normSetName(row.name), series);
    if (row.aka) byName.set(normSetName(row.aka), series);
  }
}

const excludeNames = new Set((lists.exclude ?? []).map((r) => normSetName(r.name)));

/** Product names that are never a main or side booster (tins, promos, structure decks, etc.). */
export const EXCLUDE_RE = /structure deck|starter deck|starter set|\bdecks\b|\btins?\b|mega[ -]?pack|mega tin|ots tournament|tournament pack|championship|prize card|promotional|\bpromos?\b|speed duel|duelist pack|legendary decks?|lost art|advent calendar|demo deck|movie pack|premium pack|gold series|astral pack|champion pack|battle pack|thank you pack|winner'?s pack|limited pack|chronicles deck|rarity collection|quarter century|collector'?s tin|world championship|kc grand|dark beginning|dark revelation|retro pack|hobby league|exclusive pack|secret utility|sabrina/i;

const SIDE_PREFIX = /^(battles of legend|dragons of legend|ghosts from the past|maze of |magnificent |brothers of legend|duel overload|duel power|justice hunters|phantom revenge|glorious victors|tactical masters|amazing defenders|ancient guardians|crossover breakers|dark saviors|destiny soldiers|fists of the gadgets|fusion enforcers|genesis impact|hidden summoners|high-speed riders|king'?s court|mystic fighters|number hunters|pendulum evolution|secret slayers|shadows in valhalla|spirit warriors|the grand creators|the infinity chasers|the secret forces|toon chaos|valiant smashers|wing raiders|wild survivors)\b/i;

/** Classify a TCG set as a main (core) booster, a side booster, or neither. Curated list first (name, not code alone), then a conservative heuristic for unknown future sets. */
export function classifySet(set: { name: string; code: string; count: number; tcgDate?: string }): Series | null {
  if (isAnniversarySetName(set.name) || isAbsorbedAlias(set.name, set.code)) return null;
  const n = normSetName(set.name);
  if (byName.has(n)) return byName.get(n)!;
  if (excludeNames.has(n)) return null;
  if (!set.tcgDate) return null;
  if (EXCLUDE_RE.test(set.name)) return null;
  if (SIDE_PREFIX.test(set.name)) return 'side';
  const letters = /^[A-Z]{4}$/.test(set.code.toUpperCase());
  // Prefer excluding unknowns unless they look like a core booster pack.
  if (letters && set.count >= 90 && set.count <= 130) return 'main';
  return null;
}

/** Match an existing collection to a catalog set by name (never by set code alone — codes can be shared). */
export function findExisting(collections: Collection[], set: { name: string; code: string }): Collection | undefined {
  const names = familyNames(set);
  return collections.find((c) => {
    if (c.kind === 'custom' || c.kind === 'binder') return false;
    return names.has(normSetName(c.name));
  });
}

function familyNames(set: { name: string; code: string }): Set<string> {
  const names = new Set([normSetName(set.name)]);
  const family = familyForCollection({ name: set.name, setCode: set.code });
  if (family) {
    names.add(normSetName(family.tileName));
    for (const a of family.aliasNames) names.add(normSetName(a));
  }
  return names;
}

const uniqueId = (id: string, used: Set<string>) => {
  if (!used.has(id)) return id;
  let i = 2;
  while (used.has(`${id}-${i}`)) i++;
  return `${id}-${i}`;
};

export interface CatalogSyncResult {
  data: AppData;
  changed: boolean;
  added: number;
  newlyFlagged: number;
  notice?: string;
}

function isRebuildableCatalog(c: Collection): boolean {
  return c.origin === 'catalog' || (c.source === 'YGOPRODeck' && c.kind === 'set');
}

function hasUserTicks(c: Collection): boolean {
  return c.cards.some((x) => x.owned || x.ownedUpdatedAt);
}

/** Merge classified booster sets into the user's collections without duplicating or dropping ticks. */
export function applyCatalog(data: AppData, sets: TcgSet[], opts: { badgeNew: boolean; previousCodes: string[] }): CatalogSyncResult {
  const prev = new Set(opts.previousCodes);
  const next = data.collections.map((c) => ({ ...c }));
  const used = new Set(next.map((c) => c.id));
  let added = 0, newlyFlagged = 0;
  // Fold a 1.0.1 "Magic Ruler" tile into the real "Spell Ruler" tile first, so the loop below
  // never renames the alias tile into a second "Spell Ruler" (Beat B3).
  const absorbed = absorbAliasCollections(next);

  for (const s of sets) {
    const series = classifySet(s);
    if (!series) continue;
    // vc62: sets Devin moved to Special Binder (A-Z) (MAMO) are never added back as their own set.
    if (isAzOnlyCatalogSet(data, s.code, s.name)) continue;
    const codeKey = s.code.toUpperCase();
    const isUnseen = !prev.has(codeKey) && !prev.has(`NAME:${normSetName(s.name)}`);
    const isNew = opts.badgeNew && isUnseen;
    const existing = findExisting(next, s);
    const family = familyForCollection({ name: s.name, setCode: s.code });
    const officialCount = family?.tcgCount ?? s.count;
    const tileName = family?.tileName ?? s.name;
    const tileCode = family?.tileCode ?? s.code;
    if (existing) {
      existing.series = series;
      existing.tcgDate = existing.tcgDate || s.tcgDate;
      existing.officialCount = officialCount;
      if (family) {
        existing.name = tileName;
        existing.setCode = tileCode;
      } else {
        existing.setCode = existing.setCode || s.code;
      }
      if (isNew) { existing.isNew = true; newlyFlagged++; }
    } else {
      const id = uniqueId(slug(tileName) || tileCode.toLowerCase(), used);
      used.add(id);
      next.push({
        id,
        name: tileName,
        kind: 'set',
        source: 'YGOPRODeck',
        origin: 'catalog',
        series,
        setCode: tileCode,
        tcgDate: s.tcgDate || undefined,
        officialCount,
        isNew: isNew || undefined,
        cardsLoaded: false,
        cards: [],
      });
      added++;
      if (isNew) newlyFlagged++;
    }
  }

  absorbAliasCollections(next);

  const kept = next.filter((c) => {
    if (!isRebuildableCatalog(c) || hasUserTicks(c) || c.kind !== 'set') return true;
    const series = classifySet({ name: c.name, code: c.setCode ?? '', count: c.officialCount ?? 0, tcgDate: c.tcgDate });
    return series != null;
  });
  const removed = kept.length !== next.length;

  const reallyChanged = absorbed || added > 0 || removed || kept.some((c) => {
    const old = data.collections.find((x) => x.id === c.id);
    if (!old) return true;
    return old.series !== c.series || old.officialCount !== c.officialCount || old.tcgDate !== c.tcgDate || old.setCode !== c.setCode || old.isNew !== c.isNew;
  });

  let notice: string | undefined;
  if (opts.badgeNew && newlyFlagged) notice = newlyFlagged === 1 ? '1 new booster set was added.' : `${newlyFlagged} new booster sets were added.`;
  else if (!opts.badgeNew && added) notice = `Added ${added} main and side booster sets from the catalog. Open a set to load its card list.`;

  return {
    data: reallyChanged ? { ...data, collections: kept, updatedAt: new Date().toISOString() } : data,
    changed: reallyChanged,
    added,
    newlyFlagged,
    notice,
  };
}

/** Merge an alias tile (Magic Ruler) into its family tile (Spell Ruler); its ticks become that printing. With no family tile yet, the alias tile becomes it. */
export function absorbAliasCollections(cols: Collection[]): boolean {
  let changed = false;
  const aliases = cols.filter((c) => c.kind === 'set' && isAbsorbedAlias(c.name, c.setCode) && isRebuildableCatalog(c));
  for (const alias of aliases) {
    const family = familyForCollection(alias);
    if (!family) continue;
    const markAlias = (c: Card): Card => {
      if (!c.owned || c.ownedPrinting) return c;
      const code = parseSetNumber(c.number)?.code;
      const spec = family.printings.find((sp) => numberMatchesSpec(c.number, sp))
        ?? family.printings.find((sp) => code != null && sp.code.toUpperCase() === code);
      return spec ? { ...c, ownedPrinting: spec.id } : c;
    };
    const canon = cols.find((c) => c !== alias && c.kind === 'set' && familyForCollection(c) === family && !isAbsorbedAlias(c.name, c.setCode));
    if (!canon) {
      alias.name = family.tileName;
      alias.setCode = family.tileCode;
      alias.cards = alias.cards.map(markAlias);
      changed = true;
      continue;
    }
    const key = (c: Card) => `${numberSuffix(c.number) ?? c.number}|${c.name}`.toLowerCase();
    const fromAlias = new Map(alias.cards.filter((c) => c.owned || c.ownedUpdatedAt).map((c) => [key(c), markAlias(c)]));
    if (!canon.cards.length) {
      canon.cards = alias.cards.map(markAlias).map((c, i) => ({ ...c, id: `${canon.id}:${i}` }));
      if (alias.cardsLoaded) canon.cardsLoaded = alias.cardsLoaded;
    } else {
      const absorbed = new Set<string>();
      canon.cards = canon.cards.map((c) => {
        const a = fromAlias.get(key(c));
        if (!a) return c;
        absorbed.add(key(c));
        // Keep whichever tick is newer; an owned canonical tick is never replaced by an unowned alias one.
        const aNewer = (a.ownedUpdatedAt ?? '') > (c.ownedUpdatedAt ?? '');
        // vc58: owned in both tiles: keep both copies (qty summed) and, if they are different printings
        // (Magic Ruler vs Spell Ruler vs 25th), keep the other printing as one more owned printing.
        if (c.owned && a.owned) {
          const qty = (c.qty ?? 1) + (a.qty ?? 1);
          if ((a.ownedPrinting ?? '') && (c.ownedPrinting ?? '') && a.ownedPrinting !== c.ownedPrinting) {
            const extra = [...(c.extraOwned ?? [])];
            if (!extra.some((e) => !e.deleted && e.ownedPrinting === a.ownedPrinting)) {
              const entry: ExtraOwned = { ownedPrinting: a.ownedPrinting!, updatedAt: a.ownedUpdatedAt ?? new Date().toISOString() };
              if (a.qty != null) entry.qty = a.qty;
              extra.push(entry);
            }
            return { ...c, qty, extraOwned: extra };
          }
          return { ...c, qty };
        }
        if (c.owned && (!a.owned || !aNewer)) return c;
        if (!a.owned && !aNewer) return c;
        return { ...c, ...pickOwned(a), owned: a.owned };
      });
      // Cards that only exist on the alias tile (MRL-E103–E130, e.g. Beaver Warrior) would otherwise
      // vanish when the tile is removed. Keep them on the family tile as that printing.
      for (const [k, a] of fromAlias) {
        if (absorbed.has(k)) continue;
        canon.cards.push({ ...a, id: `${canon.id}:alias:${a.number}` });
      }
    }
    const i = cols.indexOf(alias);
    if (i >= 0) cols.splice(i, 1);
    changed = true;
  }
  return changed;
}


export function catalogCodesFrom(sets: TcgSet[]): string[] {
  const out: string[] = [];
  for (const s of sets) {
    if (!classifySet(s)) continue;
    if (s.code) out.push(s.code.toUpperCase());
    out.push(`NAME:${normSetName(s.name)}`);
  }
  return out;
}

/** Attach fetched cards onto a catalog collection, keeping any owned ticks already recorded. */
export function attachSetCards(col: Collection, incoming: Card[]): Collection {
  // Guard: typo-prefix rows saved by vc18 (GTP2 in GFP2) are dropped before any saved row is matched, so a suffix match
  // can't hand a typo row's mark to a different-numbered row.
  col = dedupeSetCodeRows(dropTypoPrefixRows(col));
  // vc57: a saved sheet row '<card> (extended art)' is the same set slot as the catalog row of that code.
  const byKey = new Map(col.cards.map((c) => [`${c.number}|${baseNameOf(c.name)}`.toLowerCase(), c]));
  const byName = new Map<string, Card[]>();
  for (const c of col.cards) {
    const k = baseNameOf(c.name).toLowerCase();
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const bySuffix = new Map<string, Card>();
  for (const c of col.cards) {
    const suffix = numberSuffix(c.number);
    if (suffix != null) bySuffix.set(`${suffix}|${baseNameOf(c.name)}`.toLowerCase(), c);
  }
  // A saved row can be claimed by only one incoming row. A card listed twice in one set under two codes
  // (Uria: MZMU-EN000 Starlight Rare and MZMU-EN074 Rare) must not copy the first row's mark onto the second.
  const claimed = new Set<Card>();
  const claim = (c: Card | undefined) => (c && !claimed.has(c) ? c : undefined);
  const cards = incoming.map((c, i) => {
    const suffix = numberSuffix(c.number);
    const exact = claim(byKey.get(`${c.number}|${baseNameOf(c.name)}`.toLowerCase()));
    let prev = exact ?? claim(suffix != null ? bySuffix.get(`${suffix}|${baseNameOf(c.name)}`.toLowerCase()) : undefined);
    if (!prev) {
      // Name-only match (old rows saved without this code): never a saved row that carries a different code,
      // and never when this incoming row's code is already saved under another row.
      const codeSavedElsewhere = !!c.number && col.cards.some((x) => x.number.toUpperCase() === c.number.toUpperCase());
      if (!codeSavedElsewhere) {
        prev = (byName.get(c.name.toLowerCase()) ?? []).find((x) => !claimed.has(x) && (!x.number || !c.number || x.number.toUpperCase() === c.number.toUpperCase()));
      }
    }
    if (prev) claimed.add(prev);
    const merged: Card = {
      ...c,
      id: `${col.id}:${i}`,
      ...(prev ? pickOwned(prev) : {}),
      owned: prev?.owned ?? c.owned,
      ownedUpdatedAt: prev?.ownedUpdatedAt,
    };
    // Keep a saved setCode|rarity mark's rarity on the row too, so the stored rarity agrees with the mark
    // after a list reload (the fetched list has the set's first-listed rarity).
    const saved = (merged.ownedPrinting ?? '').split('|');
    if (saved.length === 2 && saved[0].toUpperCase() === (merged.number || '').toUpperCase()) {
      const listed = (merged.printings ?? []).find((q) => samePrintingId(q.id, merged.ownedPrinting))?.rarity;
      // vc57: a saved mark stores the rarity lower-cased ('ultra rare (extended art)'); show it in normal spelling.
      const titled = canonicalRarity(merged.number, saved[1]).replace(/\b[a-z]/g, (ch, i, str) => (i > 0 && str[i - 1] === "'" ? ch : ch.toUpperCase()));
      const rar = listed ?? titled;
      // Keep the stored spelling when it is the same rarity.
      if (rar && rarityKey(rar) !== rarityKey(merged.rarity)) merged.rarity = rar;
    }
    return merged;
  });
  return dropTypoPrefixRows({ ...col, cards, cardsLoaded: true, isNew: undefined });
}

const META_KEY = 'catalog-meta';
const DAY = 24 * 3600 * 1000;

type SetPrintingRef = CardInfo['printings'][number];

/** English-language TCG code (MZMU-EN074). Bare (DCR-030) and -E (MRD-E082) codes are other regions' versions of the same card. */
const isEnglishTcgCode = (code: string) => /-EN/i.test(code);

/** Same card number ignoring the region marker and zero padding: DCR-030 = DCR-EN030, LOB-027 = LOB-EN027 = LOB-E027. */
function regionBlindKey(code: string): string {
  const p = parseSetNumber(code);
  return p ? `${p.code}|${p.suffix}` : code.toUpperCase();
}

/** Set prefix of a card code: "GFP2" for GFP2-EN176. */
const codePrefix = (code: string) => code.toUpperCase().trim().split('-')[0];

/**
 * The distinct set codes one card has in this set, as rows. Extra rows are added only for English TCG codes, and only
 * when that code is not already a row of another card (`takenCodes`), so shared/odd codes (BLCR crystal beasts) never
 * duplicate a row. Same code in several rarities stays one row (its rarities become printings).
 */
function rowCodesForCard(inSet: SetPrintingRef[], takenCodes: Set<string>, setPrefix: string): SetPrintingRef[] {
  const first = inSet[0];
  const rows: SetPrintingRef[] = [first];
  const seen = new Set([regionBlindKey(first.setCode)]);
  for (const x of inSet.slice(1)) {
    const code = x.setCode.toUpperCase();
    if (seen.has(regionBlindKey(code))) continue;
    seen.add(regionBlindKey(code));
    if (!isEnglishTcgCode(code) || takenCodes.has(code)) continue;
    // A typo'd prefix is not a second card: YGOPRODeck lists GTP2-EN176/177/178/182 next to the real
    // GFP2-EN176/177/178/182 in Ghosts From the Past: The 2nd Haunting (tcgcsv has GFP2 only).
    if (setPrefix && codePrefix(code) !== setPrefix) continue;
    takenCodes.add(code); // one extra row per code, even if two cards list it (BLCR crystal beasts)
    rows.push(x);
  }
  return rows;
}

export function cardsFromSetInfo(infos: CardInfo[], setName: string, setCode: string, colId: string): Card[] {
  const perCard = infos.map((info) => {
    const byName = info.printings.filter((x) => x.setName.toLowerCase() === setName.toLowerCase());
    return byName.length ? byName : info.printings.filter((x) => x.setCode.toUpperCase().startsWith(setCode.toUpperCase() + '-') || x.setCode.toUpperCase().startsWith(setCode.toUpperCase()));
  });
  // Codes that some card lists first: that card's own row carries them.
  const takenCodes = new Set<string>();
  for (const inSet of perCard) if (inSet[0]?.setCode) takenCodes.add(inSet[0].setCode.toUpperCase());
  // Codes listed by more than one card in this set (YGOPRODeck cross-lists BLCR-EN015/016 on two Advanced Crystal
  // Beasts): never add an extra row for them, the other card's row is that code.
  const cardsPerCode = new Map<string, number>();
  for (const inSet of perCard) for (const code of new Set(inSet.map((x) => x.setCode.toUpperCase()))) cardsPerCode.set(code, (cardsPerCode.get(code) ?? 0) + 1);
  for (const [code, n] of cardsPerCode) if (n > 1) takenCodes.add(code);

  // The set's own prefix: the collection's set code, else the prefix most of the cards' first-listed codes use.
  let setPrefix = codePrefix(setCode || '');
  if (!setPrefix) {
    const counts = new Map<string, number>();
    for (const inSet of perCard) if (inSet[0]?.setCode) { const p = codePrefix(inSet[0].setCode); counts.set(p, (counts.get(p) ?? 0) + 1); }
    setPrefix = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  }

  const out: Card[] = [];
  infos.forEach((info, i) => {
    const inSet = perCard[i];
    const rowCodes = inSet.length ? rowCodesForCard(inSet, takenCodes, setPrefix) : [undefined];
    for (const p of rowCodes) {
      // Same set code in another rarity (MZMU-EN020 Collector's Rare and Super Rare): keep each as its own printing.
      const sameCode: CardPrinting[] = [];
      if (p?.setCode) {
        for (const x of info.printings) {
          if (x.setCode.toUpperCase() !== p.setCode.toUpperCase()) continue;
          if (x.setName.toLowerCase() !== p.setName.toLowerCase()) continue;
          const id = ygoPrintingId(x.setCode, x.rarity);
          if (sameCode.some((q) => samePrintingId(q.id, id))) continue;
          sameCode.push({ id, label: x.setName, number: x.setCode, rarity: canonicalRarity(x.setCode, x.rarity), price: x.price ?? null, price1st: x.price1st ?? null, priceLe: x.priceLe ?? null });
        }
      }
      out.push({
        id: `${colId}:${out.length}`,
        number: p?.setCode ?? '',
        name: info.name,
        rarity: p?.rarity ?? '',
        price: p?.price ?? info.tcgplayerPrice ?? null,
        owned: false,
        ...(sameCode.length > 1 ? { printings: sameCode } : {}),
      });
    }
  });
  return out;
}

/**
 * Guard against YGOPRODeck set-code typos. A plain set row whose code prefix differs from the set's own code, while
 * the same card also has a row with the set's prefix, is a typo copy (YGOPRODeck lists GTP2-EN176/177/178/182 next to
 * the real GFP2-EN176/177/178/182 in Ghosts From the Past: The 2nd Haunting) and is dropped, marks and binder slot
 * included. No mark is moved. A row with another prefix that is a card's only row (Battle of Chaos Dark Magician
 * 25TH-EN001) stays. Used wherever rows enter: set fetch (attachSetCards), load, backup import (replace) and the sync
 * merge (remote side and result).
 */
export function dropTypoPrefixRows(col: Collection): Collection {
  if (col.kind !== 'set' || !col.setCode || !col.cards.length) return col;
  const setPrefix = codePrefix(col.setCode);
  if (!setPrefix) return col;
  const ownNames = new Set<string>();
  for (const c of col.cards) if (c.number && codePrefix(c.number) === setPrefix) ownNames.add(c.name.trim().toLowerCase());
  const cards = col.cards.filter((c) => !(c.number && codePrefix(c.number) !== setPrefix && ownNames.has(c.name.trim().toLowerCase())));
  return cards.length === col.cards.length ? col : { ...col, cards };
}

/**
 * Card ids are `${collectionId}:${index}` and are only unique by position, so a sync merge that appends rows from a
 * remote copy (old ids) next to locally renumbered rows can end up with two rows sharing an id. Keep the first row's
 * id and give every later duplicate the lowest free `${collectionId}:${n}`.
 */
export function uniqueCardIds(col: Collection): Collection {
  const seen = new Set<string>();
  let changed = false;
  let next = 0;
  const cards = col.cards.map((c) => {
    if (c.id && !seen.has(c.id)) { seen.add(c.id); return c; }
    let id = `${col.id}:${next}`;
    while (seen.has(id)) id = `${col.id}:${++next}`;
    next++;
    seen.add(id);
    changed = true;
    return { ...c, id };
  });
  return changed ? { ...col, cards } : col;
}

/** Entry guard for whole documents: drop typo-prefix rows, keep set-collection cards out of the A-Z binder, and make every collection's row ids unique. */
export function guardCollectionRows<T extends { collections: Collection[] }>(data: T): T {
  let changed = false;
  const collections = data.collections.map((c) => {
    const next = uniqueCardIds(dropTypoPrefixRows(c));
    if (next !== c) changed = true;
    return next;
  });
  const guarded = changed ? { ...data, collections } : data;
  // vc58 (Devin: "MRL and SRL need to be consolidated to 1 collection as well"): fold a separate Magic Ruler tile
  // into Spell Ruler on every load / import / sync, keeping every owned copy. Idempotent: no alias tile, no change.
  let folded = guarded;
  if (guarded.collections.some((c) => c.kind === 'set' && isAbsorbedAlias(c.name, c.setCode) && isRebuildableCatalog(c))) {
    const cols = guarded.collections.map((c) => ({ ...c }));
    if (absorbAliasCollections(cols)) folded = { ...guarded, collections: cols };
  }
  // vc62: an A-Z-only set (MAMO) that came back is moved to trash and its cards go to Special Binder (A-Z). Idempotent.
  // vc65: the stored rarity follows the owned printing (rows switched in vc64 kept the old rarity text).
  // vc67: 275 missing English retail cards (no checkbox anywhere) are seeded into Special Binder (A-Z) once. Idempotent.
  return repairRowRarities(seedAzRetailRows(migrateAzOnlySets(dedupeSetCollections(dropAzRowsInSets(mergeAzDuplicateRows(folded)).data)).data));
}


/** Fetch the public set list (cached a day) and merge classified boosters into the collection. */
export async function runCatalogSync(data: AppData, force = false) {
  const meta = await dbGet<{ at: number; codes: string[] }>('kv', META_KEY);
  const stale = !meta || Date.now() - meta.at > DAY;
  const needNet = force || stale;
  const sets = await getCardsets(needNet);
  const result = applyCatalog(data, sets, { badgeNew: Boolean(meta) && needNet, previousCodes: meta?.codes ?? [] });
  if (needNet || result.changed) await dbSet('kv', META_KEY, { at: Date.now(), codes: catalogCodesFrom(sets) });
  return result;
}
