import { normName, queryShop, shopBlockReason, type Http, type Listing, type Shop } from './shops';

/**
 * Local shop stock cache. Answers are kept per shop and card so a card page can show the last answer without asking
 * the shop again. Blocks (403/401/429) are remembered per shop so a shop that says no isn't asked again soon.
 * Everything here fails quietly: a bad cache or full storage just means the shop is asked again.
 */

export const SHOP_CACHE_KEY = 'cardvault-shop-cache';
export const OK_TTL_MS = 6 * 60 * 60 * 1000;
export const BLOCK_TTL_MS = 24 * 60 * 60 * 1000;
export const RATE_LIMIT_TTL_MS = 60 * 60 * 1000;
const MAX_ENTRIES = 150;

export type ShopResult =
  | { s: 'ok'; at: number; listings: Listing[] }
  | { s: 'blocked'; at: number; why: string; until: number };

type Store = Record<string, ShopResult>;
type Storage2 = Pick<Storage, 'getItem' | 'setItem'>;

const okKey = (shopId: string, card: string) => `ok:${shopId}:${normName(card)}`;
const blockKey = (shopId: string) => `block:${shopId}`;

function load(storage: Storage2): Store {
  try {
    const v = JSON.parse(storage.getItem(SHOP_CACHE_KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Store) : {};
  } catch { return {}; }
}

function save(storage: Storage2, store: Store) {
  const keys = Object.keys(store);
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => store[a].at - store[b].at).slice(0, keys.length - MAX_ENTRIES).forEach((k) => delete store[k]);
  }
  try { storage.setItem(SHOP_CACHE_KEY, JSON.stringify(store)); } catch { /* storage full or blocked: ask again next time */ }
}

/** Last stored answer for a shop and card, or undefined when none is fresh. A block applies to every card. */
export function cachedShopResult(storage: Storage2, shop: Shop, card: string, now = Date.now()): ShopResult | undefined {
  const store = load(storage);
  const block = store[blockKey(shop.id)];
  if (block?.s === 'blocked' && block.until > now) return block;
  const ok = store[okKey(shop.id, card)];
  if (ok?.s === 'ok' && now - ok.at < OK_TTL_MS && Array.isArray(ok.listings)) return ok;
  return undefined;
}

/**
 * Ask a shop unless a fresh answer or block is cached. Throws only for network errors (not cached, so the caller can
 * show a link and a later tap retries). `force` skips a cached stock answer but never a cached block.
 */
export async function checkShopCached(storage: Storage2, shop: Shop, card: string, http: Http, opts: { force?: boolean; now?: number } = {}): Promise<ShopResult> {
  const now = opts.now ?? Date.now();
  const hit = cachedShopResult(storage, shop, card, now);
  if (hit && (!opts.force || hit.s === 'blocked')) return hit;
  try {
    const listings = await queryShop(shop, card, http);
    const res: ShopResult = { s: 'ok', at: now, listings };
    const store = load(storage);
    store[okKey(shop.id, card)] = res;
    delete store[blockKey(shop.id)];
    save(storage, store);
    return res;
  } catch (e) {
    const why = shopBlockReason(e);
    if (!why) throw e;
    const rate = /HTTP 429|HTTP 50[23]/.test(String((e as Error).message));
    const res: ShopResult = { s: 'blocked', at: now, why, until: now + (rate ? RATE_LIMIT_TTL_MS : BLOCK_TTL_MS) };
    const store = load(storage);
    store[blockKey(shop.id)] = res;
    save(storage, store);
    return res;
  }
}

export function agoLabel(at: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - at) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
