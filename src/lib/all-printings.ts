import type { Collection } from './types';
import { foldName } from './name-search';
import { baseCardName } from './search-popup';
import { canonicalRarity } from './rarity';
import { REPRINT_FAMILIES, familyForCollection, formatSetNumber, numberMatchesSpec, numberSuffix } from './reprint-editions';
import { familyOwnedId } from './printing-homes';

export interface ApiPrinting { setName: string; setCode: string; rarity: string; price: number | null }

export interface AllPrintingRow {
  setCode: string;
  setName: string;
  rarity: string;
  price: number | null;
  owned: boolean;
  current: boolean;
}

/**
 * vc58: on the classic retro sets (LOB, MRD, SRL, PSV, DCR, IOC) the "-EN" code is the separate
 * 25th Anniversary printing (PSV-EN094) with its own price, not another writing of the original (PSV-094).
 */
export function is25thAnniversaryCode(code: string): boolean {
  const c = (code ?? '').trim().toUpperCase();
  return REPRINT_FAMILIES.some((f) => f.printings.some((spec) => spec.region === 'EN' && /25th/i.test(spec.label) && numberMatchesSpec(c, spec)));
}

/** LOB-001 and LOB-EN001 are the same print, except a classic set's 25th Anniversary "-EN" printing (vc58). */
export function printingKey(code: string, rarity: string): string {
  return codeKey(code) + '|' + canonicalRarity(code, rarity).trim().toLowerCase();
}

const codeKey = (code: string) => {
  const c = (code ?? '').trim().toUpperCase();
  return is25thAnniversaryCode(c) ? c : c.replace(/-EN(?=\d)/, '-');
};

/**
 * vc59: the one printing an owned binder / custom row is owned as: its saved ownedPrinting (setCode|rarity) when it
 * names one, else the row's own number + rarity. Null when the row is not owned.
 */
function binderOwnedPrinting(c: Collection['cards'][number]): { code: string; rarity: string } | null {
  if (!c.owned) return null;
  const saved = (c.ownedPrinting ?? '').trim();
  const i = saved.indexOf('|');
  if (i > 0) return { code: saved.slice(0, i).trim(), rarity: saved.slice(i + 1).trim() };
  return c.number ? { code: c.number, rarity: c.rarity ?? '' } : null;
}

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
  const want = foldName(baseCardName(cardName));
  const rows = new Map<string, AllPrintingRow>();
  for (const p of api) {
    const k = printingKey(p.setCode, p.rarity);
    if (rows.has(k)) continue;
    rows.set(k, { setCode: p.setCode, setName: p.setName, rarity: canonicalRarity(p.setCode, p.rarity), price: p.price != null && p.price > 0 ? p.price : null, owned: false, current: false });
  }
  for (const col of collections) {
    for (const c of col.cards) {
      if (foldName(baseCardName(c.name)) !== want) continue;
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
        // vc59: a binder row lists its own printing plus, once hydrated, the printing it is saved as. When an A-Z row
        // keeps its own number but is owned as another printing (Spirit with Eyes of Blue: SDWD-EN033 row owned as
        // MP25-EN049 Starlight Rare), only the saved owned printing counts as owned, not every listed printing.
        const owned = binderOwnedPrinting(c);
        const owns = (code: string, rarity: string) => !!owned && printingKey(code, rarity) === printingKey(owned.code, owned.rarity);
        for (const pr of prints) add(pr.number, pr.rarity ?? '', pr.price, pr.label ?? '', owns(pr.number, pr.rarity ?? ''));
        if (!prints.length && c.number) add(c.number, c.rarity ?? '', c.price, c.set ?? '', owns(c.number, c.rarity ?? ''));
        // The owned printing still counts when it is neither listed on the row nor in the API list.
        if (owned && !prints.some((pr) => owns(pr.number, pr.rarity ?? '')) && !(!prints.length && c.number && owns(c.number, c.rarity ?? ''))) {
          add(owned.code, owned.rarity, null, c.set ?? '', true);
        }
      } else {
        // vc55: a plain set row owned as another rarity / Extended Art marks that printing, not the row's listed rarity.
        const saved = (c.ownedPrinting ?? '').trim();
        const i = saved.indexOf('|');
        const ownedRar = c.owned && i > 0 && saved.slice(0, i).toUpperCase() === (c.number || '').toUpperCase() ? saved.slice(i + 1) : (c.rarity ?? '');
        const fam = col.kind === 'set' ? familyForCollection(col) : undefined;
        if (fam && c.number) {
          // vc58: classic set rows list each family printing (Original, 25th Anniversary, ...) with its own price;
          // the row is owned as exactly one of them (its saved mark, else inferred from its number).
          const ownedId = familyOwnedId(col, c);
          const suffix = numberSuffix(c.number);
          for (const spec of fam.printings) {
            const pr = (c.printings ?? []).find((x) => x.id === spec.id);
            const code = pr?.number || (suffix != null ? formatSetNumber(spec.code, spec.region, suffix) : '');
            const label = /25th/i.test(spec.label) ? fam.tileName + ' (25th Anniversary)' : spec.label === 'Original' ? col.name : spec.label;
            add(code, pr?.rarity || c.rarity || '', pr ? pr.price : (ownedId === spec.id ? c.price : null), label, !!c.owned && ownedId === spec.id);
          }
          continue;
        }
        add(c.number, ownedRar, c.price, col.name, !!c.owned);
        for (const e of c.extraOwned ?? []) if (!e.deleted) add(c.number, e.ownedPrinting.split('|').slice(1).join('|'), null, col.name, true);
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
