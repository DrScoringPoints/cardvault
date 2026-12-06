import { createContext, useContext, useEffect, useMemo, useReducer, useRef, type Dispatch, type ReactNode } from 'react';
import { dbClear, dbGet, dbSet } from './db';
import { emptyData, type AppData, type Card, type Collection } from './types';
import { forgetSyncSecrets, getAutoSync, getSyncToken } from './settings';
import { mergeAppData } from './sync';
import { repairCollectionData } from './mojibake';

type Action =
  | { type: 'load'; data: AppData }
  | { type: 'toggle'; collectionId: string; cardId: string }
  | { type: 'applyRemote'; data: AppData }
  | { type: 'replace'; data: AppData }
  | { type: 'clear' }
  | { type: 'setCards'; collectionId: string; cards: Card[] }
  | { type: 'addCollection'; collection: Collection }
  | { type: 'patchCollection'; id: string; patch: Partial<Collection> }
  | { type: 'removeCollection'; id: string }
  | { type: 'addCard'; collectionId: string; card: Card }
  | { type: 'removeCard'; collectionId: string; cardId: string }
  | { type: 'notice'; text: string | null };

interface State { data: AppData; loaded: boolean; notice: string | null }

const now = () => new Date().toISOString();

function touchCol(c: Collection, patch: Partial<Collection>): Collection {
  return { ...c, ...patch, updatedAt: now() };
}

function reducer(state: State, a: Action): State {
  switch (a.type) {
    case 'load': return { ...state, data: a.data, loaded: true };
    case 'replace': return { ...state, data: { ...a.data, updatedAt: now() }, loaded: true };
    case 'applyRemote': {
      const merged = mergeAppData(state.data, a.data);
      return { ...state, data: { ...merged, updatedAt: state.data.updatedAt }, loaded: true };
    }
    case 'clear': return { ...state, data: emptyData(), loaded: true };
    case 'notice': return { ...state, notice: a.text };
    case 'toggle': {
      const ts = now();
      const collections = state.data.collections.map((c) =>
        c.id !== a.collectionId ? c : {
          ...c,
          updatedAt: ts,
          cards: c.cards.map((x) => x.id === a.cardId ? { ...x, owned: !x.owned, ownedUpdatedAt: ts } : x),
        });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'setCards': {
      const collections = state.data.collections.map((c) => c.id !== a.collectionId ? c : { ...c, cards: a.cards, cardsLoaded: true, isNew: undefined });
      return { ...state, data: { ...state.data, collections, updatedAt: now() } };
    }
    case 'addCollection': {
      const collections = [...state.data.collections, { ...a.collection, updatedAt: a.collection.updatedAt ?? now() }];
      return { ...state, data: { ...state.data, collections, updatedAt: now() } };
    }
    case 'patchCollection': {
      const collections = state.data.collections.map((c) => c.id === a.id ? touchCol(c, a.patch) : c);
      return { ...state, data: { ...state.data, collections, updatedAt: now() } };
    }
    case 'removeCollection': {
      const ts = now();
      const collections = state.data.collections.filter((c) => c.id !== a.id);
      const trashed = [...(state.data.trashed ?? []).filter((t) => t.id !== a.id), { id: a.id, at: ts }];
      return { ...state, data: { ...state.data, collections, trashed, updatedAt: ts } };
    }
    case 'addCard': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        if (c.id !== a.collectionId) return c;
        const removed = (c.removed ?? []).filter((r) => r.key !== `${a.card.number}|${a.card.name}`.toLowerCase());
        return { ...c, updatedAt: ts, removed, cards: [...c.cards, a.card] };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'removeCard': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        if (c.id !== a.collectionId) return c;
        const card = c.cards.find((x) => x.id === a.cardId);
        const key = card ? `${card.number}|${card.name}`.toLowerCase() : a.cardId;
        const removed = [...(c.removed ?? []).filter((r) => r.key !== key), { key, at: ts }];
        return { ...c, updatedAt: ts, removed, cards: c.cards.filter((x) => x.id !== a.cardId) };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
  }
}

const Ctx = createContext<{ state: State; dispatch: Dispatch<Action>; dataRef: { current: AppData } } | null>(null);
const KEY = 'collection';
export const COLLECTION_LS = 'cardvault-collection';

function hydrate(data: AppData): { data: AppData; changed: boolean } {
  if (data?.version !== 1 || !Array.isArray(data.collections) || !Array.isArray(data.trunks)) {
    return { data, changed: false };
  }
  return repairCollectionData(data);
}

function readLocal(): AppData | undefined {
  try {
    const s = localStorage.getItem(COLLECTION_LS);
    if (!s) return undefined;
    const d = JSON.parse(s) as AppData;
    if (d?.version !== 1 || !Array.isArray(d.collections) || !Array.isArray(d.trunks)) return undefined;
    const { data, changed } = hydrate(d);
    if (changed) writeLocal(data);
    return data;
  } catch { /* ignore bad / missing storage */ }
  return undefined;
}

function writeLocal(data: AppData) {
  try {
    if (data.collections.length) localStorage.setItem(COLLECTION_LS, JSON.stringify(data));
    else localStorage.removeItem(COLLECTION_LS);
  } catch { /* quota / private mode — IndexedDB is the fallback */ }
}

function persist(data: AppData) {
  writeLocal(data);
  return data.collections.length ? dbSet('kv', KEY, data) : dbClear('kv');
}

/** Remove collection data, the cached card-text store, and the GitHub Sync token saved in this browser. */
export async function clearAllData() {
  try { localStorage.removeItem(COLLECTION_LS); } catch { /* ignore */ }
  forgetSyncSecrets();
  await Promise.all([dbClear('kv'), dbClear('cards')]);
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { data: emptyData(), loaded: false, notice: null });
  const first = useRef(true);
  const latest = useRef(state);
  latest.current = state;
  const dataRef = useRef(state.data);
  dataRef.current = state.data;

  useEffect(() => {
    const ls = readLocal();
    if (ls) dispatch({ type: 'load', data: ls });
    dbGet<AppData>('kv', KEY).then((d) => {
      const raw = d && d.version === 1 && Array.isArray(d.collections) ? d : undefined;
      const repaired = raw ? hydrate(raw) : undefined;
      const idb = repaired?.data;
      if (idb && repaired?.changed) void persist(idb);
      if (!ls && idb) {
        dispatch({ type: 'load', data: idb });
        writeLocal(idb);
      } else if (ls && idb && idb.updatedAt > ls.updatedAt) {
        dispatch({ type: 'load', data: idb });
        writeLocal(idb);
      } else if (!ls && !idb) {
        dispatch({ type: 'load', data: emptyData() });
      }
    });
    navigator.storage?.persist?.().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!state.loaded) return;
    if (first.current) { first.current = false; return; }
    void persist(state.data);
  }, [state]);

  useEffect(() => {
    const flush = () => persist(latest.current.data);
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    addEventListener('visibilitychange', onHide);
    addEventListener('pagehide', flush);
    return () => { removeEventListener('visibilitychange', onHide); removeEventListener('pagehide', flush); };
  }, []);

  const value = useMemo(() => ({ state, dispatch, dataRef }), [state]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}

export function shouldAutoSync(): boolean {
  return getAutoSync() && Boolean(getSyncToken());
}
