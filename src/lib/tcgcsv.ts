import { dbGet, dbSet } from './db';
import { canonicalRarity } from './rarity';
import { baseNormSetName, baseSetCode, numberMatchesSpec, parseSetNumber, pickByRarity, normRarity, type PrintingSpec, type TcgcsvPrinting } from './reprint-editions';
import { isFirstEditionSubtype, isLimitedSubtype, isUnlimitedSubtype } from './limited-edition';
export { pickByRarity, normRarity, type TcgcsvPrinting };

const SNAPSHOT_URL = `${import.meta.env.BASE_URL}tcgcsv-prices.json`;
const TTL_MS = 24 * 3600 * 1000;

interface RawPrice {
  productId: number;
  marketPrice?: number | null;
  midPrice?: number | null;
  lowPrice?: number | null;
  subTypeName?: string;
}

export interface TcgcsvGroupInfo {
  id: number;
  name: string;
  abbreviation: string;
}

export interface ReprintPriceSnapshot {
  fetchedAt: string;
  source?: string;
  index?: TcgcsvGroupInfo[];
  /** 2 = one row per number + rarity (several rows can share a suffix). Older snapshots kept one row per number. */
  format?: number;
  groups: Record<string, { printingId?: string; code?: string; region?: string; printings: Array<[number, TcgcsvPrinting]> }>;
}

/** Rows for one tcgcsv group, by card-number suffix. A suffix can have several rarities (MAMO-EN001 Ultra, Starlight, …). */
export type TcgcsvGroupMap = Map<number, TcgcsvPrinting[]>;

function groupRows(rows: Array<[number, TcgcsvPrinting]> | undefined): TcgcsvGroupMap {
  const map: TcgcsvGroupMap = new Map();
  for (const [suffix, rec] of rows ?? []) {
    const list = map.get(suffix) ?? [];
    list.push(rec);
    map.set(suffix, list);
  }
  return map;
}

/** Every snapshot row by exact card number (upper case). The one price source for printings, quick-add and card pages. */
export type PriceIndex = Map<string, TcgcsvPrinting[]>;

export function buildPriceIndex(snap: ReprintPriceSnapshot | null | undefined): PriceIndex {
  const idx: PriceIndex = new Map();
  // Some numbers are listed in two groups. A reprint-family group always wins (PSV-EN000 is the
  // 25th Anniversary price, not "Worldwide English"); otherwise keep the lower Unlimited price
  // (RP01-EN089 in "Retro Pack" vs "Retro Pack (2020 Date Reprint)"), the copy most people hold.
  const fromFamily = new WeakSet<TcgcsvPrinting>();
  const groups = Object.values(snap?.groups ?? {}).sort((a, b) => Number(!a.printingId) - Number(!b.printingId));
  for (const g of groups) {
    for (const [, rec] of g.printings ?? []) {
      const key = rec.number.toUpperCase();
      const list = idx.get(key) ?? [];
      const i = list.findIndex((r) => normRarity(r.rarity) === normRarity(rec.rarity));
      if (i < 0) list.push(rec);
      else if (!fromFamily.has(list[i]) && rec.price != null && (list[i].price == null || rec.price < list[i].price!)) list[i] = rec;
      if (g.printingId) fromFamily.add(rec);
      idx.set(key, list);
    }
  }
  return idx;
}

/** Snapshot price for an exact number + rarity, or undefined (caller keeps its own listed price). */
export function snapshotPrice(idx: PriceIndex | null | undefined, number: string, rarity: string): TcgcsvPrinting | undefined {
  if (!idx || !number) return undefined;
  return pickByRarity(idx.get(number.toUpperCase()), canonicalRarity(number, rarity));
}

/** "Ultra Rare (Extended Art)", "Secret Rare (Emblazoned Alternate Art)": an art variant the snapshot keeps as its own row. */
export function isArtVariantRarity(rarity: string | undefined): boolean {
  return /\((?:[^()]*\s)?(?:extended|alternate|alt) art\)\s*$/i.test(rarity ?? '');
}

/** Art-variant rows (Extended Art, Alternate Art) the snapshot lists for this exact set number. */
export function artVariantRows(idx: PriceIndex | null | undefined, number: string): TcgcsvPrinting[] {
  if (!idx || !number) return [];
  const num = number.toUpperCase();
  return (idx.get(num) ?? []).filter((r) => r.number.toUpperCase() === num && isArtVariantRarity(r.rarity));
}

let indexMem: Promise<PriceIndex | null> | undefined;
let indexNow: PriceIndex | null = null;
export function getPriceIndex(): Promise<PriceIndex | null> {
  if (!indexMem) indexMem = loadReprintPriceSnapshot().then((s) => (indexNow = s ? buildPriceIndex(s) : null));
  return indexMem;
}
/** Already-loaded index, or null while it loads. */
export function priceIndexNow(): PriceIndex | null { return indexNow; }

/** Date of the bundled price snapshot, once loaded. */
export async function pricesAsOf(): Promise<string | null> {
  return (await loadReprintPriceSnapshot())?.fetchedAt ?? null;
}

function positive(n: unknown): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}


/** Prefer Unlimited TCGplayer market; skip 1st Edition and Limited so reprint comparisons stay like-for-like. */
export function pickUnlimitedMarket(rows: RawPrice[]): number | null {
  if (!rows.length) return null;
  const unl = rows.find((r) => isUnlimitedSubtype(r.subTypeName));
  if (unl) return positive(unl.marketPrice);
  // Limited is its own edition (tin promos, prize cards). Do not treat it, or a sealed-product
  // "Normal" row sitting next to Limited, as the Unlimited card price.
  if (rows.some((r) => isLimitedSubtype(r.subTypeName))) return null;
  const playable = rows.filter((r) => !isFirstEditionSubtype(r.subTypeName));
  const normal = playable.find((r) => (r.subTypeName ?? '').trim().toLowerCase() === 'normal');
  // Modern TCG rows are often 1st Edition only. A lone 1st Edition market is the card's
  // listed price (also stored as price1st). Do not drop it.
  const row = playable.length === 1 ? playable[0] : normal ?? (rows.length === 1 ? rows[0] : undefined);
  return positive(row?.marketPrice);
}

/** 1st Edition market only. Returns null when tcgcsv has no 1st Edition row — never invents a price. */
export function pickFirstEditionMarket(rows: RawPrice[]): number | null {
  const row = rows.find((r) => isFirstEditionSubtype(r.subTypeName));
  return positive(row?.marketPrice);
}

/** Limited Edition market only. "Unlimited" must not match. Never invents a price. */
export function pickLimitedEditionMarket(rows: RawPrice[]): number | null {
  const row = rows.find((r) => isLimitedSubtype(r.subTypeName));
  return positive(row?.marketPrice);
}

interface CachedGroup { at: number; snapshotAt: string; printings: Array<[number, TcgcsvPrinting]> }

let snapshotMem: Promise<ReprintPriceSnapshot | null> | undefined;

/** Same-origin snapshot (public/tcgcsv-prices.json). tcgcsv.com does not send Access-Control-Allow-Origin. */
export async function loadReprintPriceSnapshot(): Promise<ReprintPriceSnapshot | null> {
  if (!snapshotMem) {
    snapshotMem = (async () => {
      try {
        const res = await fetch(SNAPSHOT_URL);
        if (!res.ok) return null;
        const data = await res.json() as ReprintPriceSnapshot;
        if (!data?.groups) return null;
        return data;
      } catch {
        return null;
      }
    })();
  }
  return snapshotMem;
}

/** Match a set name/code to a tcgcsv group. Prefers an exact name, then a unique abbreviation. */
export function findTcgcsvGroup(snap: ReprintPriceSnapshot | null | undefined, name?: string, code?: string): TcgcsvGroupInfo | undefined {
  const index = snap?.index ?? [];
  if (!index.length) return undefined;
  const n = name ? baseNormSetName(name) : '';
  const rawCode = (code ?? '').trim();
  const parsed = parseSetNumber(rawCode.includes('-') ? rawCode : '');
  const abbrev = (parsed?.code || baseSetCode(rawCode) || rawCode).toUpperCase();
  if (n) {
    const byName = index.filter((g) => baseNormSetName(g.name) === n);
    if (byName.length === 1) return byName[0];
    if (byName.length > 1) {
      const codeHit = abbrev ? byName.find((g) => g.abbreviation.toUpperCase() === abbrev) : undefined;
      return codeHit ?? byName[0];
    }
  }
  if (!abbrev) return undefined;
  const byCode = index.filter((g) => g.abbreviation.toUpperCase() === abbrev);
  if (byCode.length === 1) return byCode[0];
  if (n && byCode.length > 1) {
    const named = byCode.find((g) => baseNormSetName(g.name) === n || baseNormSetName(g.name).includes(n));
    if (named) return named;
  }
  return byCode[0];
}

export async function getTcgcsvGroup(spec: Partial<Pick<PrintingSpec, 'code' | 'region'>> & { tcgcsvGroupId: number }, force = false): Promise<TcgcsvGroupMap> {
  const groupId = spec.tcgcsvGroupId;
  if (!groupId) return new Map();
  const snap = await loadReprintPriceSnapshot();
  const snapshotAt = snap?.fetchedAt ?? '';
  const key = `tcgcsv3:${groupId}:${snapshotAt}`;
  const hit = await dbGet<CachedGroup>('kv', key);
  let rows: Array<[number, TcgcsvPrinting]>;
  if (!force && hit && hit.snapshotAt === snapshotAt && Date.now() - hit.at < TTL_MS && Array.isArray(hit.printings)) {
    rows = hit.printings;
  } else {
    rows = snap?.groups[String(groupId)]?.printings ?? [];
    await dbSet('kv', key, { at: Date.now(), snapshotAt, printings: rows } satisfies CachedGroup);
  }
  if (spec.code != null && spec.region != null) {
    rows = rows.filter(([, rec]) => numberMatchesSpec(rec.number, { code: spec.code!, region: spec.region! }));
  }
  return groupRows(rows);
}
