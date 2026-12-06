import type { Card, Collection, Stats } from './types';

export function computeStats(cards: Card[]): Stats {
  let owned = 0, value = 0, ownedValue = 0;
  for (const c of cards) {
    const p = c.price ?? 0;
    value += p;
    if (c.owned) { owned++; ownedValue += p; }
  }
  const total = cards.length;
  return { total, owned, pct: total ? (owned / total) * 100 : 0, value, ownedValue, cost: value - ownedValue };
}

export const money = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export function rarityBreakdown(cards: Card[]) {
  const map = new Map<string, { rarity: string; total: number; owned: number }>();
  for (const c of cards) {
    const key = c.rarity || 'Unknown';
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
  const official = col.officialCount && col.officialCount > 0 ? col.officialCount : null;
  const pending = col.cardsLoaded === false || (official != null && s.total < official);
  const total = official ?? (s.total || null);
  const pct = total ? (s.owned / total) * 100 : 0;
  const countLabel = total != null ? `${s.owned} / ${total} cards` : '—';
  const complete = !pending && s.total > 0 && s.owned >= (official ?? s.total);
  const status = pending ? 'Open to load list'
    : complete ? 'Complete ✓'
    : s.cost > 0 ? `${money(s.cost)} to finish`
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
  const official = col.officialCount;
  return typeof official === 'number' && official > 0 && col.cards.length < official;
}
