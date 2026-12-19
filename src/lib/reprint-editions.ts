import type { Card, CardPrinting } from './types';
import familiesJson from '../data/reprint-families.json';

const normName = (s: string) =>
  s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();

/** A configured printing of a retro booster family (NA original, a renamed reprint, 25th, …). */
export interface PrintingSpec {
  id: string;
  label: string;
  tcgcsvGroupId: number;
  code: string;
  region: '' | 'EN';
}

export interface ReprintFamily {
  id: string;
  tileName: string;
  tileCode: string;
  aliasNames: string[];
  aliasCodes: string[];
  /** Unique TCG card count in the shared checklist (not YGOPRODeck's mixed-print num_of_cards). */
  tcgCount: number;
  printings: PrintingSpec[];
}

/** Retro main boosters with more than one collectible printing, kept on one catalog tile. */
export const REPRINT_FAMILIES: ReprintFamily[] = familiesJson as ReprintFamily[];

const byCode = new Map<string, ReprintFamily>();
const byNormName = new Map<string, ReprintFamily>();
for (const f of REPRINT_FAMILIES) {
  byCode.set(f.tileCode, f);
  for (const a of f.aliasCodes) byCode.set(a, f);
  byNormName.set(normName(f.tileName.replace(/\(25th anniversary edition\)\s*$/i, '').replace(/^the\s+/i, '')), f);
  for (const a of f.aliasNames) byNormName.set(normName(a.replace(/\(25th anniversary edition\)\s*$/i, '').replace(/^the\s+/i, '')), f);
}

/** Bare set code, dropping -EN / -E region suffixes (IOC-EN → IOC). */
export function baseSetCode(code?: string): string {
  const c = (code ?? '').toUpperCase().trim();
  const m = c.match(/^([A-Z0-9]+?)(?:-EN|-E)?$/);
  return m?.[1] ?? c;
}

export function isAnniversarySetName(name: string): boolean {
  return /\(25th anniversary edition\)\s*$/i.test(name.trim());
}

/** Compare set titles ignoring a leading "The" and a trailing 25th-edition tag. */
export function baseNormSetName(name: string): string {
  return normName(name.replace(/\(25th anniversary edition\)\s*$/i, '').replace(/^the\s+/i, ''));
}

export function familyForCollection(col: { name?: string; setCode?: string }): ReprintFamily | undefined {
  if (col.name) {
    const hit = byNormName.get(baseNormSetName(col.name));
    if (hit) return hit;
  }
  const code = baseSetCode(col.setCode);
  return code ? byCode.get(code) : undefined;
}

/** Magic Ruler (and similar) is a printing on the family's tile, not its own catalog set. */
export function isAbsorbedAlias(name: string, setCode?: string): boolean {
  const f = familyForCollection({ name, setCode });
  if (!f) return false;
  const n = baseNormSetName(name);
  if (n === baseNormSetName(f.tileName)) return false;
  if (isAnniversarySetName(name)) return false;
  return f.aliasNames.some((a) => n === baseNormSetName(a))
    || f.aliasCodes.includes(baseSetCode(setCode));
}

export interface ParsedSetNumber {
  code: string;
  region: '' | 'E' | 'EN';
  suffix: number;
}

/** PSV-000, PSV-E037, PSV-EN104, MRL-039, MRL-E104, SRL-EN039. */
export function parseSetNumber(number: string): ParsedSetNumber | null {
  const m = number.toUpperCase().trim().match(/^([A-Z0-9]+)-(EN|E)?(\d+)$/);
  if (!m) return null;
  return { code: m[1], region: (m[2] ?? '') as '' | 'E' | 'EN', suffix: Number(m[3]) };
}

export function numberSuffix(number: string): number | null {
  return parseSetNumber(number)?.suffix ?? null;
}

export function padSetNumber(n: number): string {
  return String(n).padStart(3, '0');
}

export function formatSetNumber(code: string, region: '' | 'E' | 'EN', suffix: number): string {
  const mid = region ? `-${region}` : '-';
  return `${code.toUpperCase()}${mid}${padSetNumber(suffix)}`;
}

export function numberMatchesSpec(number: string, spec: { code: string; region: '' | 'EN' | 'E' }): boolean {
  const p = parseSetNumber(number);
  return !!p && p.code === spec.code.toUpperCase() && p.region === spec.region;
}

export interface TcgcsvPrinting {
  number: string;
  rarity: string;
  price: number | null;
  price1st?: number | null;
  priceLe?: number | null;
}

export function normRarity(r: string | undefined): string {
  const n = (r ?? '').toLowerCase().replace(/[^a-z]/g, '');
  // Short Print and Super Short Print are Commons to TCGplayer (one Common row per number).
  return n === 'shortprint' || n === 'supershortprint' ? 'common' : n;
}

/**
 * The row for this rarity. With no exact rarity match, a lone row is used (a reprint can
 * carry a different rarity name); with several rows and no match, nothing — never another rarity's price.
 */
export function pickByRarity(rows: TcgcsvPrinting[] | undefined, rarity: string | undefined): TcgcsvPrinting | undefined {
  if (!rows?.length) return undefined;
  const want = normRarity(rarity);
  if (want) {
    const hit = rows.find((r) => normRarity(r.rarity) === want);
    if (hit) return hit;
  }
  return rows.length === 1 ? rows[0] : undefined;
}

export function applyFamilyPrintings(
  cards: Card[],
  family: ReprintFamily,
  byId: Map<string, Map<number, TcgcsvPrinting[]>>,
): Card[] {
  return cards.map((c) => {
    const suffix = numberSuffix(c.number);
    const printings: CardPrinting[] = family.printings.map((spec) => {
      const hit = suffix != null ? pickByRarity(byId.get(spec.id)?.get(suffix), c.rarity) : undefined;
      return {
        id: spec.id,
        label: spec.label,
        number: hit?.number ?? (suffix != null ? formatSetNumber(spec.code, spec.region, suffix) : ''),
        rarity: hit?.rarity || c.rarity,
        price: hit?.price ?? null,
        price1st: hit?.price1st ?? null,
        priceLe: hit?.priceLe ?? null,
      };
    });
    return { ...c, printings };
  });
}

/** Set name for a printing row, naming the reprint when the number belongs to one: "Spell Ruler (25th Anniversary)" for SRL-EN010. */
export function printingSetLabel(setName: string, number: string): string {
  for (const f of REPRINT_FAMILIES) {
    const spec = f.printings.find((s) => /25th/i.test(s.label) && numberMatchesSpec(number, s));
    if (spec) return /25th|anniversary/i.test(setName) ? setName : `${setName} (${spec.label})`;
  }
  return setName;
}
