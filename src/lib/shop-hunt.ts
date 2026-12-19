import type { Card, Collection, WishItem } from './types';
import { classifySetEra, isStartedSet, type VaultEraId } from './vault-eras';
import { marketUnit } from './stats';

export type ShopHuntScope = 'started' | 'wishlist' | 'all';

export interface ShopHuntFilter {
  maxPrice: number | null;
  scope: ShopHuntScope;
  era: VaultEraId | 'all';
  setId: string;
  query: string;
}

export interface ShopHuntRow {
  key: string;
  cardId: string;
  collectionId: string;
  collectionName: string;
  setCode: string;
  era: VaultEraId;
  name: string;
  number: string;
  rarity: string;
  price: number | null;
  fromWishlist: boolean;
  card?: Card;
  col?: Collection;
}

export function buildShopHuntList(
  collections: Collection[],
  wishlist: WishItem[],
  filter: ShopHuntFilter,
): ShopHuntRow[] {
  const q = filter.query.trim().toLowerCase();
  const rows: ShopHuntRow[] = [];

  if (filter.scope === 'wishlist') {
    for (const w of wishlist) {
      if (w.deleted) continue;
      const wName = w.name.trim();
      if (!wName) continue;
      if (q && !wName.toLowerCase().includes(q) && !w.setCode.toLowerCase().includes(q) && !w.rarity.toLowerCase().includes(q)) {
        continue;
      }
      const p = typeof w.target === 'number' && Number.isFinite(w.target) && w.target > 0 ? w.target : null;
      if (filter.maxPrice != null && (p == null || p > filter.maxPrice)) continue;
      rows.push({
        key: 'wish:' + w.id,
        cardId: w.id,
        collectionId: '',
        collectionName: 'Wishlist',
        setCode: w.setCode || 'WISH',
        era: 'modern',
        name: wName,
        number: w.setCode || '',
        rarity: w.rarity || '',
        price: p,
        fromWishlist: true,
      });
    }
  } else {
    for (const col of collections) {
      if (col.kind !== 'set') continue;
      if (filter.scope === 'started' && !isStartedSet(col)) continue;
      if (filter.setId && col.id !== filter.setId) continue;
      const era = classifySetEra(col);
      if (filter.era !== 'all' && era !== filter.era) continue;

      for (const card of col.cards) {
        if (card.owned) continue;
        if (
          q &&
          !card.name.toLowerCase().includes(q) &&
          !card.number.toLowerCase().includes(q) &&
          !col.name.toLowerCase().includes(q)
        ) {
          continue;
        }
        const p = marketUnit(card, col);
        if (filter.maxPrice != null && (p == null || p > filter.maxPrice)) continue;
        rows.push({
          key: col.id + ':' + card.id,
          cardId: card.id,
          collectionId: col.id,
          collectionName: col.name,
          setCode: col.setCode || card.number.split('-')[0] || '',
          era,
          name: card.name,
          number: card.number,
          rarity: card.rarity,
          price: p,
          fromWishlist: false,
          card,
          col,
        });
      }
    }
  }

  // Sort: priced cards ascending (cheapest binder holes first!), unpriced last, then by name.
  rows.sort((a, b) => {
    if (a.price != null && b.price != null) {
      if (a.price !== b.price) return a.price - b.price;
      return a.name.localeCompare(b.name);
    }
    if (a.price != null) return -1;
    if (b.price != null) return 1;
    return a.name.localeCompare(b.name);
  });

  return rows;
}
