import type { WishItem } from './types';
import type { CardInfo } from './ygo';
import { wantListText } from './portfolio';

/** Lowest current TCGplayer market price for the wanted printing (or any printing). Prices come from YGOPRODeck. */
export function wishLow(item: Pick<WishItem, 'setCode' | 'rarity'> & { edition?: WishItem['edition'] }, info: Pick<CardInfo, 'printings'> | null | undefined): { price: number; setCode: string; rarity: string } | null {
  if (!info) return null;
  const code = item.setCode.trim().toUpperCase();
  const rar = item.rarity.trim().toLowerCase();
  // 1st Ed / Limited Edition wishes use that edition's snapshot price where listed, else Unlimited.
  const first = item.edition === '1st';
  const limited = item.edition === 'le';
  const rows = info.printings.map((p) => {
    if (first && p.price1st != null && p.price1st > 0) return { ...p, price: p.price1st };
    if (limited && p.priceLe != null && p.priceLe > 0) return { ...p, price: p.priceLe };
    return p;
  }).filter((p) => p.price != null && p.price > 0
    && (!code || p.setCode.toUpperCase() === code)
    && (!code || !rar || p.rarity.toLowerCase() === rar));
  if (!rows.length) return null;
  const best = rows.reduce((a, b) => (b.price! < a.price! ? b : a));
  return { price: best.price!, setCode: best.setCode, rarity: best.rarity };
}

export const liveWishes = (list: WishItem[] = []) => list.filter((w) => !w.deleted);

export function wishText(list: WishItem[]): string {
  return wantListText('Want list (CardVault)', liveWishes(list).map((w) => ({
    name: w.name, number: w.setCode || 'any printing', rarity: w.rarity || undefined,
    note: `${w.edition === '1st' ? '1st Ed, ' : w.edition === 'le' ? 'Limited Edition, ' : ''}target $${w.target.toFixed(2)}`,
  })));
}

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
