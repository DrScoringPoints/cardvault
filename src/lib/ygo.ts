import { dbGet, dbGetAll, dbSet } from './db';
import { foldName, fnameQueryVariants, nameMatchesQuery, rankNameHits } from './name-search';
import { apiCardName } from './blgg-art';
import { canonicalRarity } from './rarity';
import { artVariantRows, getPriceIndex, snapshotPrice, type PriceIndex } from './tcgcsv';

// Card text, printings, prices and image URLs come from the free YGOPRODeck API at runtime;
// nothing is bundled in this repo. Requests are serial and well under their 20/sec limit,
// and responses are cached in IndexedDB. Art is only requested when shown; the image host
// has no CORS headers, so the browser HTTP cache (31-day max-age) covers repeat views.
const API = 'https://db.ygoprodeck.com/api/v7/cardinfo.php';
const SETS_API = 'https://db.ygoprodeck.com/api/v7/cardsets.php';
const MIN_GAP_MS = 150;
const TTL_MS = 30 * 24 * 3600 * 1000;
const SETS_TTL_MS = 24 * 3600 * 1000;

export interface Printing {
  setName: string;
  setCode: string;
  rarity: string;
  price: number | null;
  /** 1st Edition market from the tcgcsv snapshot, when listed. */
  price1st?: number | null;
  /** Limited Edition market from the tcgcsv snapshot, when listed. */
  priceLe?: number | null;
}

export interface CardInfo {
  id: number;
  name: string;
  type: string;
  desc: string;
  race?: string;
  attribute?: string;
  atk?: number;
  def?: number;
  level?: number;
  archetype?: string;
  /** vc51: Link rating, Pendulum scale and frame, for the card page stats row. */
  linkval?: number;
  scale?: number;
  frameType?: string;
  typeline?: string[];
  imageUrl: string;
  /** vc51: every artwork id (card_images), for the alt-art thumbnails on the card page. */
  imageIds?: number[];
  /** vc51: true when this info came from a by-name lookup (full artwork list). Set-list responses can carry a partial list. */
  artFull?: boolean;
  pageUrl?: string;
  printings: Printing[];
  tcgplayerPrice: number | null;
  fetchedAt: string;
}

export interface TcgSet {
  name: string;
  code: string;
  count: number;
  tcgDate: string;
}

interface Cached { at: number; info: CardInfo | null }
interface CachedSets { at: number; sets: TcgSet[] }
interface CachedList { at: number; cards: CardInfo[] }

let chain: Promise<unknown> = Promise.resolve();
let lastAt = 0;
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = lastAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastAt = Date.now();
    return fn();
  });
  chain = run.catch(() => undefined);
  return run;
}

/** Names to try against the API: the sheet name, then with trailing "(extended art)" / similar suffixes stripped. */
export function queryNamesFor(name: string): { exact: string[]; fuzzy: string[] } {
  const exact: string[] = [];
  const add = (s: string) => {
    const t = s.replace(/\s+/g, ' ').trim();
    if (t && !exact.includes(t)) exact.push(t);
  };
  add(name);
  add(apiCardName(name));
  let cur = name;
  for (;;) {
    const next = cur.replace(/\s*\([^()]*\)\s*$/, '').trim();
    if (next === cur || !next) break;
    add(next);
    cur = next;
  }
  for (const s of [...exact]) add(s.replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'"));
  return { exact, fuzzy: [...exact] };
}

const memo = new Map<string, Promise<CardInfo | null>>();

export function getCardInfo(name: string): Promise<CardInfo | null> {
  const key = name.toLowerCase();
  let p = memo.get(key);
  if (!p) {
    p = lookup(name, key);
    memo.set(key, p);
    p.catch(() => memo.delete(key));
    return p.then((info) => withPrices(info));
  }
  const cached = p;
  // vc51: set-list copies can carry a partial artwork list; look the card up by name once for the full list.
  return cached.then((i) => {
    if (!i || i.artFull) return withPrices(i);
    let q = memo.get(key);
    if (!q || q === cached) {
      q = lookup(name, key);
      memo.set(key, q);
      q.catch(() => memo.delete(key));
    }
    return q.then((info) => withPrices(info));
  }, () => {
    if (memo.get(key) === cached) memo.delete(key);
    return getCardInfo(name);
  });
}

/**
 * One price source: every printing takes the tcgcsv snapshot price for its exact number + rarity
 * (the same figure set tiles, binders and totals use). A printing the snapshot does not list keeps
 * the YGOPRODeck price. Raw YGOPRODeck data stays in the caches untouched.
 */
export function applySnapshotPrices(info: CardInfo, idx: PriceIndex | null): CardInfo {
  if (!idx) return info;
  const printings = info.printings.map((p) => {
    const hit = snapshotPrice(idx, p.setCode, p.rarity);
    const rarity = canonicalRarity(p.setCode, p.rarity);
    return hit ? { ...p, rarity, price: hit.price ?? p.price, price1st: hit.price1st ?? null, priceLe: hit.priceLe ?? null } : { ...p, rarity };
  });
  // YGOPRODeck lists an Extended Art / Alternate Art card as the same set code and rarity as the regular card, so it has
  // no printing of its own. The snapshot does (own rarity row, own price): add it so it can be chosen and priced.
  const codes = new Set<string>();
  for (const p of info.printings) {
    const code = p.setCode.toUpperCase();
    if (!code || codes.has(code)) continue;
    codes.add(code);
    for (const row of artVariantRows(idx, code)) {
      const rarity = canonicalRarity(code, row.rarity);
      if (printings.some((x) => x.setCode.toUpperCase() === code && x.rarity.toLowerCase() === rarity.toLowerCase())) continue;
      printings.push({ setName: p.setName, setCode: p.setCode, rarity, price: row.price ?? null, price1st: row.price1st ?? null, priceLe: row.priceLe ?? null });
    }
  }
  return { ...info, printings };
}

async function withPrices(info: CardInfo | null): Promise<CardInfo | null> {
  if (!info) return info;
  return applySnapshotPrices(info, await getPriceIndex().catch(() => null));
}

async function withPricesAll(list: CardInfo[]): Promise<CardInfo[]> {
  const idx = await getPriceIndex().catch(() => null);
  return list.map((c) => applySnapshotPrices(c, idx));
}

const moneyOrNull = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function parsePrinting(s: { set_name?: string; set_code?: string; set_rarity?: string; set_price?: string }): Printing {
  return { setName: s.set_name ?? '', setCode: s.set_code ?? '', rarity: canonicalRarity(s.set_code, s.set_rarity), price: moneyOrNull(s.set_price) };
}

function parseOne(rec: Record<string, unknown> & { card_images?: Array<{ id?: number; image_url?: string }>; card_sets?: Array<{ set_name?: string; set_code?: string; set_rarity?: string; set_price?: string }>; card_prices?: Array<{ tcgplayer_price?: string }> }): CardInfo {
  const prices = rec.card_prices?.[0];
  return {
    id: Number(rec.id), name: String(rec.name), type: String(rec.humanReadableCardType ?? rec.type), desc: String(rec.desc ?? ''),
    race: rec.race != null ? String(rec.race) : undefined,
    attribute: rec.attribute != null ? String(rec.attribute) : undefined,
    atk: typeof rec.atk === 'number' ? rec.atk : undefined,
    def: typeof rec.def === 'number' ? rec.def : undefined,
    level: typeof rec.level === 'number' ? rec.level : undefined,
    archetype: rec.archetype != null ? String(rec.archetype) : undefined,
    linkval: typeof rec.linkval === 'number' ? rec.linkval : undefined,
    scale: typeof rec.scale === 'number' ? rec.scale : undefined,
    frameType: rec.frameType != null ? String(rec.frameType) : undefined,
    typeline: Array.isArray(rec.typeline) ? (rec.typeline as unknown[]).map(String) : undefined,
    imageUrl: rec.card_images?.[0]?.image_url ?? `https://images.ygoprodeck.com/images/cards/${rec.id}.jpg`,
    imageIds: [...new Set((rec.card_images ?? []).map((i) => Number((i as { id?: number }).id)).filter((n) => Number.isFinite(n) && n > 0))],
    pageUrl: rec.ygoprodeck_url != null ? String(rec.ygoprodeck_url) : undefined,
    printings: (rec.card_sets ?? []).map(parsePrinting),
    tcgplayerPrice: moneyOrNull(prices?.tcgplayer_price),
    fetchedAt: new Date().toISOString(),
  };
}

function parseFirst(json: { data?: Array<Record<string, unknown>> }): CardInfo | null {
  const c = json.data?.[0];
  return c ? parseOne(c as Parameters<typeof parseOne>[0]) : null;
}

async function apiGet(url: string): Promise<Response> {
  const res = await fetch(url);
  if (res.status === 429) throw new Error('Rate limited by YGOPRODeck, try again in a minute.');
  return res;
}

async function fetchCard(param: 'name' | 'fname', q: string): Promise<CardInfo | null> {
  return throttled(async () => {
    const res = await apiGet(`${API}?${param}=${encodeURIComponent(q)}`);
    if (res.status === 400) return null;
    if (!res.ok) throw new Error(`YGOPRODeck error ${res.status}`);
    return parseFirst(await res.json());
  });
}

async function lookup(name: string, key: string): Promise<CardInfo | null> {
  const hit = await dbGet<Cached>('cards', key);
  // vc51: entries cached before alt-art ids were stored get refreshed once when online; offline keeps the cached copy.
  const fresh = hit && Date.now() - hit.at < TTL_MS && (hit.info == null || Array.isArray(hit.info.printings));
  // vc51: a cached copy saved from a set list (no artFull) is refreshed by name once, so the alt-art strip shows every artwork.
  if (fresh && (hit!.info == null || (Array.isArray(hit!.info.imageIds) && hit!.info.artFull))) return hit!.info;
  if (fresh && typeof navigator !== 'undefined' && navigator.onLine === false) return hit!.info;
  const queries = queryNamesFor(name);
  let info: CardInfo | null = null;
  for (const q of queries.exact) {
    info = await fetchCard('name', q);
    if (info) { info = { ...info, artFull: true }; break; }
  }
  if (!info) {
    for (const q of queries.fuzzy) {
      info = await fetchCard('fname', q);
      if (info) break;
    }
  }
  await dbSet('cards', key, { at: Date.now(), info } satisfies Cached);
  return info;
}

export async function getCardsets(force = false): Promise<TcgSet[]> {
  const hit = await dbGet<CachedSets>('kv', 'cardsets');
  if (!force && hit && Date.now() - hit.at < SETS_TTL_MS && hit.sets?.length) return hit.sets;
  const sets = await throttled(async () => {
    const res = await apiGet(SETS_API);
    if (!res.ok) throw new Error(`YGOPRODeck error ${res.status}`);
    const raw = await res.json() as Array<{ set_name?: string; set_code?: string; num_of_cards?: number; tcg_date?: string }>;
    return raw.map((s) => ({ name: s.set_name ?? '', code: s.set_code ?? '', count: Number(s.num_of_cards) || 0, tcgDate: s.tcg_date ?? '' })).filter((s) => s.name);
  });
  await dbSet('kv', 'cardsets', { at: Date.now(), sets } satisfies CachedSets);
  return sets;
}

export async function getCardsInSet(setName: string, force = false): Promise<CardInfo[]> {
  const key = `set:${setName.toLowerCase()}`;
  const hit = await dbGet<CachedList>('kv', key);
  if (!force && hit && Date.now() - hit.at < TTL_MS && Array.isArray(hit.cards)) return withPricesAll(hit.cards);
  const cards = await throttled(async () => {
    const res = await apiGet(`${API}?cardset=${encodeURIComponent(setName)}`);
    if (res.status === 400) return [];
    if (!res.ok) throw new Error(`YGOPRODeck error ${res.status}`);
    const json = await res.json() as { data?: Array<Record<string, unknown>> };
    return (json.data ?? []).map((c) => parseOne(c as Parameters<typeof parseOne>[0]));
  });
  await dbSet('kv', key, { at: Date.now(), cards } satisfies CachedList);
  for (const c of cards) {
    const k = c.name.toLowerCase();
    if (!memo.has(k)) memo.set(k, Promise.resolve(c));
  }
  return withPricesAll(cards);
}

let namesMem: Promise<string[] | null> | undefined;

/** Official card names from the same-origin snapshot (public/card-names.json). */
export async function loadCardNames(): Promise<string[] | null> {
  if (!namesMem) {
    namesMem = (async () => {
      // vc54: try the bundled list relative to the page (Capacitor serves https://localhost/index.html), then the root.
      const base = import.meta.env.BASE_URL || './';
      const urls = [...new Set([`${base}card-names.json`, './card-names.json', '/card-names.json'])];
      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const data = await res.json() as { names?: unknown };
          if (Array.isArray(data.names)) {
            const names = data.names.filter((n): n is string => typeof n === 'string' && n.length > 0);
            if (names.length) return names;
          }
        } catch { /* try the next path */ }
      }
      return null;
    })();
    // A failed load is not cached forever, so a later search can try again.
    void namesMem.then((n) => { if (!n) namesMem = undefined; });
  }
  return namesMem;
}

async function searchCardsViaFname(query: string, num: number): Promise<CardInfo[]> {
  const seen = new Set<string>();
  const out: CardInfo[] = [];
  for (const variant of fnameQueryVariants(query)) {
    const cards = await throttled(async () => {
      const res = await apiGet(`${API}?fname=${encodeURIComponent(variant)}&num=${num}&offset=0`);
      if (res.status === 400) return [];
      if (!res.ok) throw new Error(`YGOPRODeck error ${res.status}`);
      const json = await res.json() as { data?: Array<Record<string, unknown>> };
      return (json.data ?? []).map((c) => parseOne(c as Parameters<typeof parseOne>[0]));
    });
    for (const c of cards) {
      if (!nameMatchesQuery(c.name, query)) continue;
      const k = c.name.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(c);
    }
    if (out.length) break;
  }
  return out;
}

async function cacheInfos(cards: CardInfo[]): Promise<CardInfo[]> {
  for (const c of cards) {
    const k = c.name.toLowerCase();
    if (!memo.has(k)) memo.set(k, Promise.resolve(c));
    await dbSet('cards', k, { at: Date.now(), info: c } satisfies Cached);
  }
  return withPricesAll(cards);
}

export async function searchCards(query: string, offset = 0, num = 20): Promise<{ cards: CardInfo[]; more: boolean }> {
  const q = query.trim();
  if (q.length < 2 || foldName(q).length < 2) return { cards: [], more: false };

  const names = await loadCardNames();
  if (names?.length) {
    const hits = rankNameHits(names, q);
    const page = hits.slice(offset, offset + num);
    if (!page.length) return { cards: [], more: false };
    const infos = await getCardInfos(page);
    const cards: CardInfo[] = [];
    for (const name of page) {
      const info = infos.get(name.toLowerCase());
      if (info) cards.push(info);
    }
    return { cards, more: hits.length > offset + num };
  }

  const cards = await searchCardsViaFname(q, Math.max(num + offset, num));
  return { cards: (await cacheInfos(cards)).slice(offset, offset + num), more: cards.length > offset + num };
}


/** Load many cards, using the IndexedDB cache first, then batched exact-name requests. */
export async function getCardInfos(names: string[]): Promise<Map<string, CardInfo | null>> {
  const out = new Map<string, CardInfo | null>();
  const need: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (memo.has(key)) {
      out.set(key, await memo.get(key)!);
      continue;
    }
    const hit = await dbGet<Cached>('cards', key);
    if (hit && Date.now() - hit.at < TTL_MS && (hit.info == null || Array.isArray(hit.info.printings))) {
      memo.set(key, Promise.resolve(hit.info));
      out.set(key, hit.info);
      continue;
    }
    need.push(name);
  }
  const CHUNK = 8;
  for (let i = 0; i < need.length; i += CHUNK) {
    const chunk = need.slice(i, i + CHUNK);
    let batch = new Map<string, CardInfo>();
    try {
      batch = await fetchCardBatch(chunk);
    } catch {
      batch = new Map();
    }
    for (const name of chunk) {
      const key = name.toLowerCase();
      const hit = batch.get(key) ?? [...batch.values()].find((c) => c.name.toLowerCase() === key);
      if (hit) {
        memo.set(key, Promise.resolve(hit));
        await dbSet('cards', key, { at: Date.now(), info: hit } satisfies Cached);
        out.set(key, hit);
      } else {
        out.set(key, await getCardInfo(name));
      }
    }
  }
  const idx = await getPriceIndex().catch(() => null);
  for (const [k, v] of out) if (v) out.set(k, applySnapshotPrices(v, idx));
  return out;
}

async function fetchCardBatch(names: string[]): Promise<Map<string, CardInfo>> {
  return throttled(async () => {
    const res = await apiGet(`${API}?name=${encodeURIComponent(names.join('|'))}`);
    const map = new Map<string, CardInfo>();
    if (res.status === 400) return map;
    if (!res.ok) throw new Error(`YGOPRODeck error ${res.status}`);
    const json = await res.json() as { data?: Array<Record<string, unknown>> };
    for (const rec of json.data ?? []) {
      const info = parseOne(rec as Parameters<typeof parseOne>[0]);
      map.set(info.name.toLowerCase(), info);
    }
    return map;
  });
}


interface CachedCard { at: number; info: CardInfo | null }

/** Card infos already in memory or IndexedDB (including cached set lists). Does not call the API. */
export async function listCachedCardInfos(): Promise<CardInfo[]> {
  const out: CardInfo[] = [];
  const seen = new Set<string>();
  const add = (info: CardInfo | null | undefined) => {
    if (!info?.name || !Array.isArray(info.printings)) return;
    const k = info.name.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(info);
  };
  for (const p of memo.values()) {
    try { add(await p); } catch { /* ignore */ }
  }
  const rows = await dbGetAll<CachedCard>('cards');
  for (const row of rows) {
    if (row && Date.now() - row.at < TTL_MS) add(row.info);
  }
  const kv = await dbGetAll<CachedList | CachedSets | unknown>('kv');
  for (const row of kv) {
    if (row && typeof row === 'object' && Array.isArray((row as CachedList).cards)) {
      if (Date.now() - ((row as CachedList).at || 0) < TTL_MS) {
        for (const c of (row as CachedList).cards) add(c);
      }
    }
  }
  return withPricesAll(out);
}

export function isTcgPrinting(p: Printing, tcgSetNames?: Set<string>): boolean {
  const code = p.setCode.toUpperCase();
  // Non-English region codes (JP, KR, Traditional/Simplified Chinese, Portuguese, …) are not TCG printings.
  if (/[-_]?(JP|JA|KR|TC|SC|PT)\d/.test(code) || /-(JP|JA|KR|TC|SC|PT)\b/.test(code)) return false;
  if (tcgSetNames?.has(p.setName.toLowerCase())) return true;
  if (/-EN\d|\bEN\d/.test(code) || code.includes('-EN')) return true;
  return !/[A-Z]{2,}-[A-Z]{2}/.test(code);
}

export function tcgplayerSearchUrl(name: string): string {
  return `https://www.tcgplayer.com/search/yugioh/product?productLineName=yugioh&q=${encodeURIComponent(name)}`;
}
