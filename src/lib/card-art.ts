import { dbGetAll } from './db';
import { getCardInfo, getCardsInSet, type CardInfo } from './ygo';

/** In-memory cache of lowercased card name -> YGOPRODeck numeric card ID. */
const idCache = new Map<string, number>();
let idbLoaded = false;
let idbPromise: Promise<void> | null = null;
const setLoaded = new Set<string>();

function keyOf(name: string): string {
  return name.trim().toLowerCase();
}

export function getCachedCardId(name: string): number | null {
  return idCache.get(keyOf(name)) ?? null;
}

export function seedCardIds(infos: Array<{ name: string; id: number }>): void {
  for (let i = 0; i < infos.length; i++) {
    const info = infos[i];
    if (info && info.id > 0 && info.name) {
      idCache.set(keyOf(info.name), info.id);
    }
  }
}

/** Loads any card IDs already cached in IndexedDB (zero network calls). */
export async function hydrateCachedCardIds(): Promise<number> {
  if (idbLoaded) return idCache.size;
  if (!idbPromise) {
    idbPromise = (async () => {
      try {
        const entries = await dbGetAll<{ at?: number; info?: CardInfo | null }>('cards');
        for (const e of entries) {
          if (e?.info?.id && e.info.name) {
            idCache.set(keyOf(e.info.name), e.info.id);
          }
        }
      } catch { /* ignore IDB errors in tests or private browsing */ }
      idbLoaded = true;
    })();
  }
  await idbPromise;
  return idCache.size;
}

/** Fetches all card IDs for a set in a single cached YGOPRODeck set request. */
export async function loadSetArtIds(setName: string): Promise<Map<string, number>> {
  const sk = keyOf(setName);
  if (!setLoaded.has(sk)) {
    setLoaded.add(sk);
    try {
      const infos = await getCardsInSet(setName);
      seedCardIds(infos);
    } catch {
      setLoaded.delete(sk);
    }
  }
  return idCache;
}

const inflight = new Map<string, Promise<number | null>>();

/** Lazily resolves one card's ID (used for Vault Card Sheet or visible binder cards). */
export async function resolveCardArtId(name: string): Promise<number | null> {
  const k = keyOf(name);
  const hit = idCache.get(k);
  if (hit != null) return hit;
  const existing = inflight.get(k);
  if (existing) return existing;
  const p = getCardInfo(name)
    .then((info) => {
      if (info?.id) {
        idCache.set(k, info.id);
        return info.id;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => { inflight.delete(k); });
  inflight.set(k, p);
  return p;
}
