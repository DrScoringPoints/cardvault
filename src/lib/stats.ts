import type { Card, CardCondition, Collection, Stats } from './types';
import { familyForCollection } from './reprint-editions';
import { ownedCopiesOf } from './extra-owned';
import { completionCost, formatCostToComplete, missingFirstEditionPrice, numberFor, ownedEditionOf, priceFor, rarityFor } from './printings';

export function computeStats(cards: Card[]): Stats {
  let owned = 0, value = 0, ownedValue = 0, ownedFirstFallback = 0;
  for (const c of cards) {
    const p = priceFor(c) ?? 0;
    value += p;
    if (c.owned) {
      owned++;
      ownedValue += p;
      if (missingFirstEditionPrice(c)) ownedFirstFallback++;
    }
  }
  const total = cards.length;
  const cc = completionCost(cards);
  return {
    total, owned, pct: total ? (owned / total) * 100 : 0, value, ownedValue,
    cost: cc.low, costHigh: cc.high, costRanged: cc.ranged, costMissing: cc.missing,
    costIncludesFirstEdition: cc.includesFirstEdition,
    ownedFirstFallback,
  };
}

export const money = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export function rarityBreakdown(cards: Card[]) {
  const map = new Map<string, { rarity: string; total: number; owned: number }>();
  for (const c of cards) {
    const key = rarityFor(c) || 'Unknown';
    const e = map.get(key) ?? { rarity: key, total: 0, owned: 0 };
    e.total++;
    if (c.owned) e.owned++;
    map.set(key, e);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export function rarityClass(r: string): string {
  const s = r.toLowerCase();
  if (s.includes('starlight') || s.includes('ghost')) return 'r-star';
  if (s.includes('prismatic') || s.includes('platinum') || s.includes('quarter') || s.includes('gold')) return 'r-prism';
  if (s.includes('secret')) return 'r-secret';
  if (s.includes('ultra')) return 'r-ultra';
  if (s.includes('super')) return 'r-super';
  if (s.includes('short')) return 'r-short';
  if (s.includes('rare')) return 'r-rare';
  return 'r-common';
}


/** Tile counts and status. Unopened catalog sets use officialCount (num_of_cards); $0 prices are not "Complete". */
export function tileProgress(col: Collection): { owned: number; total: number | null; pct: number; pending: boolean; countLabel: string; status: string } {
  const s = computeStats(col.cards);
  const listed = s.total;
  const built = setListIsBuilt(col);
  // A built set list is the target: YGOPRODeck's num_of_cards can count typo codes (GFP2 says 187, the list has 183).
  const official = built ? null : col.officialCount && col.officialCount > 0 ? col.officialCount : null;
  // Extra rows (e.g. Magic Ruler-only cards folded into Spell Ruler) count in the tile.
  const pending = col.cardsLoaded === false || (official != null && listed < official);
  const total = official != null ? Math.max(official, listed) : (listed || null);
  const pct = total ? (s.owned / total) * 100 : 0;
  const countLabel = total != null ? `${s.owned} / ${total} cards` : '—';
  const complete = !pending && s.total > 0 && s.owned >= (official ?? s.total);
  const finish = formatCostToComplete({ low: s.cost, high: s.costHigh, ranged: s.costRanged, missing: s.costMissing, includesFirstEdition: s.costIncludesFirstEdition }, 'to finish');
  const status = pending ? 'Open to load list'
    : complete ? 'Complete ✓'
    : s.cost > 0 || s.costHigh > 0 || s.costMissing > 0 ? (finish.note ? `${finish.text} (${finish.note})` : finish.text)
    : s.total ? 'Prices unknown'
    : 'Empty';
  return { owned: s.owned, total, pct, pending, countLabel, status };
}

export function matchesOwnedPrinting(
  card: { number: string; rarity: string; owned: boolean },
  printing: { setCode: string; rarity: string },
): boolean {
  return card.owned
    && card.number.toUpperCase() === printing.setCode.toUpperCase()
    && card.rarity.toLowerCase() === printing.rarity.toLowerCase();
}

/** Imported + custom collections, not empty catalog tiles. */
export function userFacingCollectionCount(cols: Collection[]): number {
  return cols.filter((c) => c.origin !== 'catalog' && c.source !== 'YGOPRODeck').length;
}

/** Calendar date (YYYY-MM-DD) is after today in the local timezone. */
export function isUpcomingDate(tcgDate?: string, now = new Date()): boolean {
  if (!tcgDate || !/^\d{4}-\d{2}-\d{2}/.test(tcgDate)) return false;
  const day = tcgDate.slice(0, 10);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return day > `${y}-${m}-${d}`;
}

/** A collection has something worth exporting (at least one card). */
export function hasExportableData(cols: Collection[]): boolean {
  return cols.some((c) => c.cards.length > 0);
}

/** True when a catalog set should refetch its card list (compacted ticks only, or never loaded). */
export function setListNeedsReload(col: Collection): boolean {
  if (col.kind === 'custom' || col.kind === 'binder') return false;
  if (col.cardsLoaded === false) return true;
  // Once the list was built from the fetched set, it is complete. YGOPRODeck's num_of_cards can be higher than the
  // rows we show (GFP2: 187 vs 183 filtered rows), which made every open refetch the list.
  if (setListIsBuilt(col)) return false;
  const family = familyForCollection(col);
  const official = family?.tcgCount ?? col.officialCount;
  return typeof official === 'number' && official > 0 && col.cards.length < official;
}

/** True when a catalog set's card list has been fetched and built (not a compact sync copy of ticks only). */
export function setListIsBuilt(col: Collection): boolean {
  return col.kind === 'set' && col.cardsLoaded === true && col.cards.length > 0;
}

/** One physical card: same name + set code + rarity + edition, even when listed in two collections. */
export function ownedIdentityKey(card: Card, col?: Collection): string {
  return [
    card.name.trim().toLowerCase(),
    numberFor(card, col).toUpperCase(),
    rarityFor(card, col).toLowerCase(),
    ownedEditionOf(card) ?? 'unl',
  ].join('|');
}

export const COLLECTION_WORTH_RULE = 'Same card + set code + rarity + edition in more than one collection is counted once. A 1st Edition, a Limited Edition, and an Unlimited of the same printing are counted separately. Quantity and condition are applied when set.';

/** Price data (TCGplayer market via YGOPRODeck / tcgcsv) has no per-condition prices, so these labeled multipliers are used. */
export const CONDITION_MULT: Record<CardCondition, number> = { NM: 1, LP: 0.85, MP: 0.7, HP: 0.5, DMG: 0.3 };
export const CONDITION_RULE = 'Condition values use a multiplier on the Near Mint market price (LP 85%, MP 70%, HP 50%, Damaged 30%) because the price data has no per-condition prices.';

/** Market value of one copy right now (condition multiplier applied), or null when unpriced. */
export function marketUnit(card: Card, col?: Collection): number | null {
  const p = priceFor(card, col);
  return p != null && p > 0 ? p * CONDITION_MULT[card.condition ?? 'NM'] : null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Basis from scratch: paid x qty when entered, else market x qty (undefined when unpriced). */
export function freshBasis(card: Card, col?: Collection): number | undefined {
  const qty = card.qty ?? 1;
  if (card.paid != null) return r2(card.paid * qty);
  const u = marketUnit(card, col);
  return u == null ? undefined : r2(u * qty);
}

export const BASIS_RULE = 'Gain/loss = current value minus cost basis. Basis is what you paid when you enter it, otherwise the market value when the card was marked owned, so adding cards never shows up as a gain. Changing printing, edition or condition resets an unpaid basis to market.';

export interface OwnedEntry {
  key: string;
  /** name-free printing key used by price marks: NUMBER|rarity|edition */
  markKey: string;
  card: Card;
  col: Collection;
  name: string;
  number: string;
  rarity: string;
  edition: '1st' | 'unl' | 'le';
  unit: number | null;
  condition: CardCondition;
  qty: number;
  value: number;
  basis: number | undefined;
  fallback: boolean;
}

/** One entry per physical printing owned (see COLLECTION_WORTH_RULE), with qty and condition applied to value. */
export function ownedEntries(collections: Collection[]): OwnedEntry[] {
  const best = new Map<string, OwnedEntry>();
  for (const col of collections) {
    for (const row of col.cards) {
      if (!row.owned) continue;
      // Main copy plus any extra copies on the row (another rarity, or a copy folded in from A-Z). Copies of the
      // same printing on one row are one physical stack: their quantities and bases add up.
      const copies = ownedCopiesOf(row);
      const cards = copies.length > 1 ? sumSameKey(copies, col) : copies;
      for (const card of cards) {
      const key = ownedIdentityKey(card, col);
      const unit = priceFor(card, col);
      const prev = best.get(key);
      const qty = card.qty ?? 1;
      // Same card in two collections is counted once. Qty and basis always come from the same copy
      // (the one with more copies, then the one with a usable / higher unit price).
      const better = !prev
        || qty > prev.qty
        || (qty === prev.qty && ((prev.unit == null || prev.unit <= 0) && unit != null && unit > 0
          || (prev.unit != null && unit != null && unit > prev.unit)));
      if (!better) continue;
      const edition = ownedEditionOf(card) ?? 'unl';
      const number = numberFor(card, col).toUpperCase();
      const rarity = rarityFor(card, col);
      const condition = card.condition ?? prev?.condition ?? 'NM';
      best.set(key, {
        key, markKey: `${number}|${rarity.toLowerCase()}|${edition}`, card, col, name: card.name, number, rarity, edition,
        unit, condition, qty, value: (unit != null && unit > 0 ? unit : 0) * CONDITION_MULT[condition] * qty,
        basis: card.basis,
        fallback: missingFirstEditionPrice(card, col),
      });
      }
    }
  }
  return [...best.values()];
}

/** Copies on one row with the same identity key become one card with summed qty and basis. */
function sumSameKey(copies: Card[], col: Collection): Card[] {
  const out = new Map<string, Card>();
  for (const c of copies) {
    const k = ownedIdentityKey(c, col);
    const prev = out.get(k);
    if (!prev) { out.set(k, c); continue; }
    const basis = prev.basis != null || c.basis != null ? r2((prev.basis ?? 0) + (c.basis ?? 0)) : undefined;
    out.set(k, { ...prev, qty: (prev.qty ?? 1) + (c.qty ?? 1), basis });
  }
  return [...out.values()];
}

export function collectionWorth(collections: Collection[]): { value: number; owned: number; missing: number; firstFallback: number; copies: number; basis: number; tracked: number; trackedValue: number; untracked: number } {
  let value = 0, missing = 0, firstFallback = 0, copies = 0, basis = 0, tracked = 0, trackedValue = 0, untracked = 0;
  const entries = ownedEntries(collections);
  for (const e of entries) {
    if (e.unit != null && e.unit > 0) value += e.value;
    else missing++;
    if (e.fallback) firstFallback++;
    copies += e.qty;
    if (e.basis != null) { basis += e.basis; tracked++; trackedValue += e.value; } else untracked++;
  }
  return { value, owned: entries.length, missing, firstFallback, copies, basis, tracked, trackedValue, untracked };
}
