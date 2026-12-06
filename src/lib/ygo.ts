import { dbGet, dbSet } from './db';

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
  imageUrl: string;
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
  }
  return p;
}

const moneyOrNull = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function parsePrinting(s: { set_name?: string; set_code?: string; set_rarity?: string; set_price?: string }): Printing {
  return { setName: s.set_name ?? '', setCode: s.set_code ?? '', rarity: s.set_rarity ?? '', price: moneyOrNull(s.set_price) };
}

function parseOne(rec: Record<string, unknown> & { card_images?: Array<{ image_url?: string }>; card_sets?: Array<{ set_name?: string; set_code?: string; set_rarity?: string; set_price?: string }>; card_prices?: Array<{ tcgplayer_price?: string }> }): CardInfo {
  const prices = rec.card_prices?.[0];
  return {
    id: Number(rec.id), name: String(rec.name), type: String(rec.humanReadableCardType ?? rec.type), desc: String(rec.desc ?? ''),
    race: rec.race != null ? String(rec.race) : undefined,
    attribute: rec.attribute != null ? String(rec.attribute) : undefined,
    atk: typeof rec.atk === 'number' ? rec.atk : undefined,
    def: typeof rec.def === 'number' ? rec.def : undefined,
    level: typeof rec.level === 'number' ? rec.level : undefined,
    archetype: rec.archetype != null ? String(rec.archetype) : undefined,
    imageUrl: rec.card_images?.[0]?.image_url ?? `https://images.ygoprodeck.com/images/cards/${rec.id}.jpg`,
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
  if (hit && Date.now() - hit.at < TTL_MS && (hit.info == null || Array.isArray(hit.info.printings))) return hit.info;
  const queries = queryNamesFor(name);
  let info: CardInfo | null = null;
  for (const q of queries.exact) {
    info = await fetchCard('name', q);
    if (info) break;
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
  if (!force && hit && Date.now() - hit.at < TTL_MS && Array.isArray(hit.cards)) return hit.cards;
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
  return cards;
}

export async function searchCards(query: string, offset = 0, num = 20): Promise<{ cards: CardInfo[]; more: boolean }> {
  const q = query.trim();
  if (q.length < 2) return { cards: [], more: false };
  const cards = await throttled(async () => {
    const res = await apiGet(`${API}?fname=${encodeURIComponent(q)}&num=${num}&offset=${offset}`);
    if (res.status === 400) return [];
    if (!res.ok) throw new Error(`YGOPRODeck error ${res.status}`);
    const json = await res.json() as { data?: Array<Record<string, unknown>> };
    return (json.data ?? []).map((c) => parseOne(c as Parameters<typeof parseOne>[0]));
  });
  return { cards, more: cards.length === num };
}

export function isTcgPrinting(p: Printing, tcgSetNames?: Set<string>): boolean {
  const code = p.setCode.toUpperCase();
  if (tcgSetNames?.has(p.setName.toLowerCase())) return true;
  if (/[-_]?(JP|JA|KR|TC|SC)\d/.test(code) || /-(JP|JA|KR|TC|SC)\b/.test(code)) return false;
  if (/-EN\d|\bEN\d/.test(code) || code.includes('-EN')) return true;
  return !/[A-Z]{2,}-[A-Z]{2}/.test(code);
}

export function tcgplayerSearchUrl(name: string): string {
  return `https://www.tcgplayer.com/search/yugioh/product?productLineName=yugioh&q=${encodeURIComponent(name)}`;
}
