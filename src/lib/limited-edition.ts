import type { AppData, Card, CardPrinting, Collection, OwnedEdition } from './types';

/** tcgcsv subTypeName for Limited Edition. Do not use /limited/i — that also matches "Unlimited". */
export function isLimitedSubtype(subTypeName?: string | null): boolean {
  const t = (subTypeName ?? '').trim().toLowerCase();
  return t === 'limited' || t === 'limited edition';
}

export function isUnlimitedSubtype(subTypeName?: string | null): boolean {
  return (subTypeName ?? '').trim().toLowerCase() === 'unlimited';
}

export function isFirstEditionSubtype(subTypeName?: string | null): boolean {
  return /1st edition/i.test(subTypeName ?? '');
}

export function setCodePrefix(numberOrCode?: string): string {
  const raw = (numberOrCode ?? '').toUpperCase().trim();
  const m = raw.match(/^([A-Z0-9]+)(?:-|$)/);
  return m?.[1] ?? raw;
}

/**
 * Tin promo products and other Limited-only items (the tin itself, not the Mega Pack
 * that ships with some modern tins — those are 1st Edition in tcgcsv).
 */
export function isLimitedEditionProduct(setName?: string, setCode?: string): boolean {
  const code = setCodePrefix(setCode);
  if (/^MP\d+$/i.test(code)) return false;
  const n = (setName ?? '').trim();
  if (/mega\s*packs?/i.test(n)) return false;
  if (/^(CT\d+|TN\d+|ZTIN)$/i.test(code)) return true;
  if (/\bcollect(?:ors?|ible)\s+tins?\b/i.test(n)) return true;
  if (/\btins?\b/i.test(n)) return true;
  return false;
}

export type EditionHints = {
  setName?: string;
  setCode?: string;
  number?: string;
  price1st?: number | null;
  priceLe?: number | null;
};

/** True when this printing is Limited Edition (no 1st Edition prompt). */
export function isLimitedEditionPrinting(p: EditionHints): boolean {
  if (p.price1st != null && p.price1st > 0) return false;
  if (p.priceLe != null && p.priceLe > 0) return true;
  const code = p.setCode || setCodePrefix(p.number);
  return isLimitedEditionProduct(p.setName, code);
}

/** Edition to store when the user adds or marks this printing. */
export function defaultOwnedEdition(p: EditionHints, requested?: OwnedEdition): OwnedEdition {
  if (isLimitedEditionPrinting(p)) return 'le';
  return requested === '1st' ? '1st' : requested === 'le' ? 'le' : 'unl';
}

export function editionShortLabel(edition?: OwnedEdition | 'any' | null): string {
  if (edition === '1st') return '1st Ed';
  if (edition === 'le') return 'Limited Edition';
  if (edition === 'unl') return 'Unlimited';
  return '';
}

function positive(n: number | null | undefined): number | null {
  return n != null && Number.isFinite(n) && n > 0 ? n : null;
}

/** Market price to show for a printing row (Limited, or Unlimited plus 1st when listed). */
export function formatPrintingPrices(
  p: EditionHints & { price: number | null },
  money: (n: number | null | undefined) => string,
): string {
  if (isLimitedEditionPrinting(p)) {
    const v = positive(p.priceLe) ?? positive(p.price);
    return v != null ? `Limited ${money(v)}` : 'Limited Edition';
  }
  const parts: string[] = [];
  if (positive(p.price) != null) parts.push(money(p.price));
  if (positive(p.price1st) != null) parts.push(`1st ${money(p.price1st)}`);
  return parts.join(' · ') || '—';
}

export function hintsForCard(card: Card, col?: { name: string; setCode?: string }): EditionHints {
  const id = card.ownedPrinting;
  const list = card.printings ?? [];
  const p = (id ? list.find((x) => x.id === id) : undefined)
    ?? list.find((x) => x.number.toUpperCase() === (card.number || '').toUpperCase())
    ?? list[0];
  return {
    setName: p?.label || card.set || col?.name,
    setCode: col?.setCode,
    number: p?.number || card.number,
    price1st: p?.price1st,
    priceLe: p?.priceLe,
  };
}

export function isLimitedEditionCard(card: Card, col?: { name: string; setCode?: string }): boolean {
  return isLimitedEditionPrinting(hintsForCard(card, col));
}

/**
 * If an owned card was saved as 1st Edition but the printing is a Limited Edition
 * tin/promo, move the mark to Limited Edition and keep quantity, basis, and the rest.
 */
export function migrateLimitedEditionCard(card: Card, col?: { name: string; setCode?: string }): Card {
  if (!card.owned || card.ownedEdition !== '1st') return card;
  if (!isLimitedEditionCard(card, col)) return card;
  return { ...card, ownedEdition: 'le' };
}

export function migrateLimitedEditionMarks<T extends { collections: Collection[]; wishlist?: AppData['wishlist'] }>(data: T): T {
  let changed = false;
  const collections = data.collections.map((c) => {
    let any = false;
    const cards = c.cards.map((card) => {
      const next = migrateLimitedEditionCard(card, c);
      if (next !== card) any = true;
      return next;
    });
    if (!any) return c;
    changed = true;
    return { ...c, cards };
  });
  let wishlist = data.wishlist;
  if (wishlist?.length) {
    const next = wishlist.map((w) => {
      if (w.edition !== '1st' || w.deleted) return w;
      if (!isLimitedEditionProduct(undefined, w.setCode) && !isLimitedEditionPrinting({ number: w.setCode, setCode: w.setCode })) return w;
      changed = true;
      return { ...w, edition: 'le' as const };
    });
    if (next !== wishlist) wishlist = next;
  }
  if (!changed) return data;
  return { ...data, collections, ...(wishlist ? { wishlist } : {}) };
}

/** Convenience for a CardPrinting plus its set name. */
export function printingIsLimited(p: CardPrinting, setName?: string, setCode?: string): boolean {
  return isLimitedEditionPrinting({ setName: p.label || setName, setCode, number: p.number, price1st: p.price1st, priceLe: p.priceLe });
}

/** After a printing change or a first tick: Limited printings are always "le"; drop a stale "le" mark. */
export function editionForPrinting(card: Card, col?: { name: string; setCode?: string }): OwnedEdition {
  if (isLimitedEditionPrinting(hintsForCard(card, col))) return 'le';
  if (card.ownedEdition === 'le') return 'unl';
  return card.ownedEdition === '1st' ? '1st' : 'unl';
}
