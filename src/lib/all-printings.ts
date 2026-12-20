import type { Collection } from './types';
import { foldName } from './name-search';
import { canonicalRarity } from './rarity';

export interface ApiPrinting { setName: string; setCode: string; rarity: string; price: number | null }

export interface AllPrintingRow {
  setCode: string;
  setName: string;
  rarity: string;
  price: number | null;
  owned: boolean;
  current: boolean;
}

/** LOB-001 and LOB-EN001 are the same print. */
export function printingKey(code: string, rarity: string): string {
  const c = (code ?? '').trim().toUpperCase().replace(/-EN(?=\d)/, '-');
  return c + '|' + canonicalRarity(code, rarity).trim().toLowerCase();
}

const codeKey = (code: string) => (code ?? '').trim().toUpperCase().replace(/-EN(?=\d)/, '-');

/**
 * Every printing of one card: YGOPRODeck card_sets (set_price) merged with printings already in his
 * collections. One row per set code + rarity. Price: the card_sets price when > 0, else his stored
 * price for that row, else null (shown as —).
 */
export function mergeAllPrintings(
  cardName: string,
  api: readonly ApiPrinting[],
  collections: readonly Collection[],
  currentCode = '',
): AllPrintingRow[] {
  const want = foldName(cardName);
  const rows = new Map<string, AllPrintingRow>();
  for (const p of api) {
    const k = printingKey(p.setCode, p.rarity);
    if (rows.has(k)) continue;
    rows.set(k, { setCode: p.setCode, setName: p.setName, rarity: canonicalRarity(p.setCode, p.rarity), price: p.price != null && p.price > 0 ? p.price : null, owned: false, current: false });
  }
  for (const col of collections) {
    for (const c of col.cards) {
      if (foldName(c.name) !== want) continue;
      const add = (code: string, rarity: string, price: number | null | undefined, setName: string, owned: boolean) => {
        if (!code) return;
        const k = printingKey(code, rarity);
        const cur = rows.get(k);
        if (cur) {
          if (cur.price == null && price != null && price > 0) cur.price = price;
          if (owned) cur.owned = true;
          if (!cur.setName) cur.setName = setName;
        } else {
          rows.set(k, { setCode: code, setName, rarity, price: price != null && price > 0 ? price : null, owned, current: false });
        }
      };
      const prints = c.printings ?? [];
      if (col.kind === 'binder' || col.kind === 'custom') {
        for (const pr of prints) add(pr.number, pr.rarity ?? '', pr.price, pr.label ?? '', !!c.owned);
        if (!prints.length && c.number) add(c.number, c.rarity ?? '', c.price, c.set ?? '', !!c.owned);
      } else {
        add(c.number, c.rarity ?? '', c.price, col.name, !!c.owned);
      }
    }
  }
  const cur = codeKey(currentCode);
  const out = [...rows.values()];
  for (const r of out) r.current = !!cur && codeKey(r.setCode) === cur;
  out.sort((a, b) =>
    Number(b.current) - Number(a.current)
    || a.setCode.localeCompare(b.setCode, undefined, { numeric: true, sensitivity: 'base' })
    || a.rarity.localeCompare(b.rarity));
  return out;
}

export const printingPriceText = (p: number | null, money: (n: number | null | undefined) => string) => (p == null ? '—' : money(p));
