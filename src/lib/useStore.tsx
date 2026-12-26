import { createContext, useContext, useEffect, useMemo, useReducer, useRef, type Dispatch, type ReactNode } from 'react';
import { dbClear, dbGet, dbSet } from './db';
import { emptyData, type AppData, type BoxCheck, type BrowsePrefs, type Card, type CardPrinting, type CardCondition, type Collection, type PriceMark, type WishItem, type WorthSnapshot } from './types';
import { MAX_PRICE_MARKS } from './sync';
import { freshBasis, marketUnit } from './stats';
import { pruneEmptyTrunks } from './binders';
import { recoverWipedBinders } from './binder-recovery';
import { editionForPrinting, migrateLimitedEditionMarks } from './limited-edition';
import { backfillCollectionPrintings, migrateSetRarityMarks } from './printings';
import { pushRecent, togglePinList } from './dashboard-order';
import { stripPrintings } from './printings';
import { forgetSyncSecrets, getAutoSync, getSyncToken } from './settings';
import { mergeAppData } from './sync';
import { repairCollectionData } from './mojibake';
import { assignBinder, renameBinder } from './binders';
import { guardCollectionRows } from './catalog';
import { catalogCodeMap, dropAzRowsInSets, foldAz, unownedAzNames } from './binder-dedupe';
import { getCardInfos } from './ygo';
import { rowKey } from './row-identity';
import { addCopyOfRarity, addOwnedRarity, chooseOwnedRarity, liveExtras, markKeepBoth, patchExtraRarity, removeExtraRarity, restoreCard, supportsExtraOwned, type ExtraPatch } from './extra-owned';
import { targetRowIndex } from './row-identity';
import { isPersonalBinder } from './binders';
import { PersonalRemoveConfirm, askPersonalRemove } from '../components/PersonalRemoveConfirm';

type Action =
  | { type: 'load'; data: AppData }
  | { type: 'toggle'; collectionId: string; cardId: string; rowKey?: string }
  | { type: 'applyRemote'; data: AppData }
  | { type: 'replace'; data: AppData }
  | { type: 'clear' }
  | { type: 'setCards'; collectionId: string; cards: Card[] }
  | { type: 'setCardsBatch'; items: Array<{ collectionId: string; cards: Card[] }> }
  | { type: 'addCollection'; collection: Collection }
  | { type: 'patchCollection'; id: string; patch: Partial<Collection> }
  | { type: 'removeCollection'; id: string }
  | { type: 'addCard'; collectionId: string; card: Card }
  | { type: 'removeCard'; collectionId: string; cardId: string; rowKey?: string }
  | { type: 'notice'; text: string | null }
  | { type: 'setOwnedPrinting'; collectionId: string; cardId: string; rowKey?: string; printingId: string; printing?: CardPrinting; addRarity?: boolean; keepBoth?: boolean; keepNumber?: boolean }
  | { type: 'extraRarity'; collectionId: string; cardId: string; rowKey?: string; printingId: string; op: 'copy' | 'remove' | 'patch'; patch?: ExtraPatch }
  | { type: 'restoreCard'; collectionId: string; cardId: string; rowKey?: string; card: Card }
  | { type: 'setOwnedEdition'; collectionId: string; cardId: string; rowKey?: string; edition: '1st' | 'unl' | 'le' }
  | { type: 'setEditionAll'; collectionId: string; edition: '1st' | 'unl' | 'le' }
  | { type: 'setAddedAt'; collectionId: string; cardId: string; rowKey?: string; addedAt: string }
  | { type: 'setCardMeta'; collectionId: string; cardId: string; rowKey?: string; condition?: CardCondition; qty?: number; paid?: number | null }
  | { type: 'seedBasis'; day: string }
  | { type: 'putWish'; item: WishItem }
  | { type: 'putBoxCheck'; box: BoxCheck }
  | { type: 'snapshot'; snap: WorthSnapshot; mark?: PriceMark }
  | { type: 'setBrowse'; patch: BrowsePrefs }
  | { type: 'togglePin'; id: string }
  | { type: 'touchRecent'; id: string }
  | { type: 'setBinder'; id: string; binder: string | null; pages?: string | null }
  | { type: 'renameBinder'; from: string; to: string }
  | { type: 'foldAzCatalog'; catalog: Map<string, string[]> }
  | { type: 'undoScan'; collectionId: string; rowKey: string; prev: Card | null };

interface State { data: AppData; loaded: boolean; notice: string | null }

const now = () => new Date().toISOString();

function touchCol(c: Collection, patch: Partial<Collection>): Collection {
  return { ...c, ...patch, updatedAt: now() };
}

/** Owned-state change on one card: a newly owned card gets addedAt + basis; an unpaid basis follows printing/edition changes. */
/** addedAt given to cards that were already owned when 1.0.3 arrived (noon Dec 6, 2026 in Phoenix). */
export const UPGRADE_ADDED_AT = '2026-12-06T19:00:00.000Z';

function withBasis(prev: Card, next: Card, col: Collection, ts: string): Card {
  if (!prev.owned) return { ...next, addedAt: prev.addedAt ?? ts, basis: prev.basis ?? freshBasis(next, col) };
  return { ...next, basis: freshBasis(next, col) ?? prev.basis };
}


/** Persistable card fields, ignoring rebuildable printings. Used so hydrate/no-op setCards do not bump updatedAt. */
export function cardsPersistEqual(a: Card[], b: Card[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.id !== y.id) return false;
    const keys = new Set([...Object.keys(x), ...Object.keys(y)].filter((k) => k !== 'printings'));
    for (const k of keys) {
      if ((x as unknown as Record<string, unknown>)[k] !== (y as unknown as Record<string, unknown>)[k]) return false;
    }
  }
  return true;
}

function cardsWithPrintingsEqual(a: Card[], b: Card[]): boolean {
  if (a === b) return true;
  if (!cardsPersistEqual(a, b)) return false;
  for (let i = 0; i < a.length; i++) {
    if (JSON.stringify(a[i].printings ?? null) !== JSON.stringify(b[i].printings ?? null)) return false;
  }
  return true;
}

/**
 * The one row a card action targets. Id when it names exactly one row; with duplicate ids, the stable key
 * (set code + name) the UI passed; otherwise none, so a mark never lands on a different row.
 */
function targetCard(c: Collection, a: { collectionId: string; cardId: string; rowKey?: string }): Card | undefined {
  if (c.id !== a.collectionId) return undefined;
  const i = targetRowIndex(c.cards, a.cardId, a.rowKey);
  return i < 0 ? undefined : c.cards[i];
}

export function reducer(state: State, a: Action): State {
  switch (a.type) {
    case 'load': {
      const data = recoverWipedBinders(guardCollectionRows(backfillCollectionPrintings(a.data)));
      return { ...state, data: { ...data, trunks: pruneEmptyTrunks(data.trunks, data.collections) }, loaded: true };
    }
    case 'replace': {
      const data = recoverWipedBinders(guardCollectionRows(backfillCollectionPrintings(a.data)));
      return { ...state, data: { ...data, trunks: pruneEmptyTrunks(data.trunks, data.collections), updatedAt: now() }, loaded: true };
    }
    case 'applyRemote': {
      const merged = recoverWipedBinders(guardCollectionRows(migrateSetRarityMarks(migrateLimitedEditionMarks(mergeAppData(state.data, a.data)))));
      return { ...state, data: { ...merged, trunks: pruneEmptyTrunks(merged.trunks, merged.collections), updatedAt: state.data.updatedAt }, loaded: true };
    }
    case 'clear': return { ...state, data: emptyData(), loaded: true };
    case 'notice': return { ...state, notice: a.text };
    case 'toggle': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        const target = targetCard(c, a);
        return !target ? c : {
          ...c,
          updatedAt: ts,
          cards: c.cards.map((x) => {
            if (x !== target) return x;
            const owned = !x.owned;
            // Unchecking keeps the add date, basis, printing and the rest, so an accidental uncheck
            // followed by a re-check brings back the first date and the original basis (gains don't reset).
            if (!owned) return { ...x, owned, ownedUpdatedAt: ts };
            const next: Card = { ...x, owned, ownedUpdatedAt: ts, addedAt: x.addedAt ?? ts, ownedEdition: editionForPrinting({ ...x, owned: true }, c) };
            return { ...next, basis: x.basis ?? freshBasis(next, c) };
          }),
        };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'setOwnedPrinting': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        const target = targetCard(c, a);
        return !target ? c : {
          ...c,
          updatedAt: ts,
          cards: c.cards.map((x) => {
            if (x !== target) return x;
            const p = a.printing;
            // Plain set rows: picking a rarity makes it the row's one owned rarity; the old rarity stops being owned (vc64).
            // vc64: "Keep both" is the only way to own another rarity of the same set code next to the current one.
            if (a.keepBoth && p && supportsExtraOwned(c)) return markKeepBoth(addOwnedRarity(x, c, p, ts));
            if (a.addRarity && p && supportsExtraOwned(c)) return chooseOwnedRarity(x, c, p, ts);
            if (p && supportsExtraOwned(c) && liveExtras(x).length > 0) return chooseOwnedRarity(x, c, p, ts);
            const printings = p ? [...(x.printings ?? []).filter((q) => q.id !== p.id), p] : x.printings;
            const next = p
              ? { ...x, owned: true, ownedPrinting: p.id || a.printingId, ownedUpdatedAt: ts, number: a.keepNumber ? x.number : (p.number || x.number), rarity: a.keepNumber ? x.rarity : (p.rarity || x.rarity), set: p.label || x.set, price: p.price ?? x.price, printings }
              : { ...x, owned: true, ownedPrinting: a.printingId, ownedUpdatedAt: ts };
            const marked = { ...next, ownedEdition: editionForPrinting(next, c) };
            return withBasis(x, marked, c, ts);
          }),
        };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'extraRarity': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        const target = targetCard(c, a);
        if (!target || !supportsExtraOwned(c)) return c;
        return {
          ...c,
          updatedAt: ts,
          cards: c.cards.map((x) => x !== target ? x
            : a.op === 'copy' ? addCopyOfRarity(x, c, a.printingId, ts)
            : a.op === 'remove' ? removeExtraRarity(x, a.printingId, ts)
            : patchExtraRarity(x, c, a.printingId, a.patch ?? {}, ts)),
        };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'restoreCard': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        const target = targetCard(c, a);
        return !target ? c : { ...c, updatedAt: ts, cards: c.cards.map((x) => (x === target ? restoreCard(x, a.card) : x)) };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'setOwnedEdition': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        const target = targetCard(c, a);
        return !target ? c : {
          ...c,
          updatedAt: ts,
          cards: c.cards.map((x) => x === target ? withBasis(x, { ...x, owned: true, ownedEdition: a.edition, ownedUpdatedAt: ts }, c, ts) : x),
        };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'setAddedAt': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        const target = targetCard(c, a);
        return !target ? c : { ...c, updatedAt: ts, cards: c.cards.map((x) => x === target ? { ...x, addedAt: a.addedAt, ownedUpdatedAt: ts } : x) };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'setEditionAll': {
      const ts = now();
      const collections = state.data.collections.map((c) =>
        c.id !== a.collectionId ? c : {
          ...c,
          updatedAt: ts,
          cards: c.cards.map((x) => x.owned && (x.ownedEdition ?? 'unl') !== a.edition ? withBasis(x, { ...x, ownedEdition: a.edition, ownedUpdatedAt: ts }, c, ts) : x),
        });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'setCardMeta': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        const target = targetCard(c, a);
        return !target ? c : {
          ...c,
          updatedAt: ts,
          cards: c.cards.map((x) => {
            if (x !== target) return x;
            const next: Card = { ...x, owned: true, ownedUpdatedAt: ts };
            if ('condition' in a) next.condition = a.condition === 'NM' ? undefined : a.condition;
            if ('qty' in a) next.qty = a.qty && a.qty > 1 ? Math.floor(a.qty) : undefined;
            if ('paid' in a) next.paid = a.paid != null && a.paid >= 0 ? Math.round(a.paid * 100) / 100 : undefined;
            if (!x.owned) return { ...next, addedAt: x.addedAt ?? ts, basis: x.basis ?? freshBasis(next, c) };
            if ('paid' in a || 'condition' in a || next.paid != null) return { ...next, basis: freshBasis(next, c) ?? x.basis };
            // qty change with no paid price: new copies at today's market, removed copies take their share of basis
            const oldQ = x.qty ?? 1, newQ = next.qty ?? 1;
            if (x.basis == null) return { ...next, basis: freshBasis(next, c) };
            const u = marketUnit(next, c) ?? 0;
            const basis = newQ >= oldQ ? x.basis + (newQ - oldQ) * u : x.basis * (newQ / oldQ);
            return { ...next, basis: Math.round(basis * 100) / 100 };
          }),
        };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'seedBasis': {
      let changed = false;
      const collections = state.data.collections.map((c) => {
        let touched = false;
        const cards = c.cards.map((x) => {
          if (!x.owned || (x.basis != null && x.addedAt)) return x;
          // Cards already owned on or before the 1.0.3 upgrade get Dec 6, 2026. A later tick
          // from a 1.0.1/1.0.2 client that then syncs uses that tick (or sync) date, not Dec 6.
          const addedAt = x.addedAt ?? (x.ownedUpdatedAt && x.ownedUpdatedAt > UPGRADE_ADDED_AT ? x.ownedUpdatedAt : UPGRADE_ADDED_AT);
          const basis = x.basis ?? freshBasis(x, c);
          touched = true;
          return basis == null ? { ...x, addedAt } : { ...x, addedAt, basis };
        });
        if (!touched) return c;
        changed = true;
        return { ...c, cards };
      });
      if (!changed && state.data.gainsSince) return state;
      return { ...state, data: { ...state.data, collections, gainsSince: state.data.gainsSince ?? a.day, updatedAt: now() } };
    }
    case 'putBoxCheck': {
      const boxChecks = [...(state.data.boxChecks ?? []).filter((b) => b.id !== a.box.id), a.box];
      return { ...state, data: { ...state.data, boxChecks, updatedAt: now() } };
    }
    case 'putWish': {
      const wishlist = [...(state.data.wishlist ?? []).filter((w) => w.id !== a.item.id), a.item];
      return { ...state, data: { ...state.data, wishlist, updatedAt: now() } };
    }
    case 'snapshot': {
      const snapshots = [...(state.data.snapshots ?? []).filter((s) => s.date !== a.snap.date), a.snap].sort((x, y) => x.date.localeCompare(y.date));
      let priceMarks = state.data.priceMarks;
      if (a.mark) priceMarks = [...(priceMarks ?? []).filter((m) => m.date !== a.mark!.date), a.mark].sort((x, y) => x.date.localeCompare(y.date)).slice(-MAX_PRICE_MARKS);
      return { ...state, data: { ...state.data, snapshots, priceMarks, updatedAt: now() } };
    }
    case 'setBrowse': {
      const browse = { ...(state.data.browse ?? {}), ...a.patch };
      return { ...state, data: { ...state.data, browse, updatedAt: now() } };
    }
    case 'togglePin': {
      const browse = { ...(state.data.browse ?? {}), pins: togglePinList(state.data.browse?.pins, a.id) };
      return { ...state, data: { ...state.data, browse, updatedAt: now() } };
    }
    case 'touchRecent': {
      const browse = { ...(state.data.browse ?? {}), recents: pushRecent(state.data.browse?.recents, a.id, now()) };
      return { ...state, data: { ...state.data, browse, updatedAt: now() } };
    }
    case 'setCards': {
      const cur = state.data.collections.find((c) => c.id === a.collectionId);
      if (!cur) return state;
      const persistEqual = cardsPersistEqual(cur.cards, a.cards);
      if (persistEqual && cur.cardsLoaded && !cur.isNew && cardsWithPrintingsEqual(cur.cards, a.cards)) return state;
      const collections = state.data.collections.map((c) => {
        if (c.id !== a.collectionId) return c;
        return { ...c, cards: a.cards, cardsLoaded: true, isNew: undefined, ...(persistEqual ? {} : { updatedAt: now() }) };
      });
      // A set list that just loaded may hold cards the A-Z binder also lists: they live in the set only.
      const deduped = dropAzRowsInSets({ ...state.data, collections }).data;
      return { ...state, data: { ...deduped, ...(persistEqual && deduped.collections === collections ? {} : { updatedAt: now() }) } };
    }
    case 'setCardsBatch': {
      if (!a.items.length) return state;
      const byId = new Map(a.items.map((x) => [x.collectionId, x.cards]));
      let anyChanged = false;
      let anyPersistChanged = false;
      const ts = now();
      const collections = state.data.collections.map((c) => {
        const nextCards = byId.get(c.id);
        if (!nextCards) return c;
        const persistEqual = cardsPersistEqual(c.cards, nextCards);
        if (persistEqual && c.cardsLoaded && !c.isNew && cardsWithPrintingsEqual(c.cards, nextCards)) return c;
        anyChanged = true;
        if (!persistEqual) anyPersistChanged = true;
        return { ...c, cards: nextCards, cardsLoaded: true, isNew: undefined, ...(persistEqual ? {} : { updatedAt: ts }) };
      });
      if (!anyChanged) return state;
      const deduped = dropAzRowsInSets({ ...state.data, collections }).data;
      return { ...state, data: { ...deduped, ...(!anyPersistChanged && deduped.collections === collections ? {} : { updatedAt: ts }) } };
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
        let card = a.card;
        if (card.owned) {
          card = { ...card, addedAt: card.addedAt ?? ts, ownedUpdatedAt: card.ownedUpdatedAt ?? ts, basis: card.basis ?? freshBasis(card, c) };
        }
        return { ...c, updatedAt: ts, removed, cards: [...c.cards, card] };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'removeCard': {
      const ts = now();
      const collections = state.data.collections.map((c) => {
        if (c.id !== a.collectionId) return c;
        const card = targetCard(c, a);
        if (!card) return c;
        const key = `${card.number}|${card.name}`.toLowerCase();
        const removed = [...(c.removed ?? []).filter((r) => r.key !== key), { key, at: ts }];
        return { ...c, updatedAt: ts, removed, cards: c.cards.filter((x) => x !== card) };
      });
      return { ...state, data: { ...state.data, collections, updatedAt: ts } };
    }
    case 'setBinder':
      return { ...state, data: assignBinder(state.data, a.id, a.binder, a.pages) };
    case 'renameBinder':
      return { ...state, data: renameBinder(state.data, a.from, a.to) };
    case 'foldAzCatalog': {
      const next = foldAz(state.data, now(), a.catalog);
      return next === state.data ? state : { ...state, data: { ...next, updatedAt: now() } };
    }
    case 'undoScan': {
      const ts = now();
      const target = a.rowKey.toLowerCase();
      const collections = state.data.collections.map((c) => {
        if (c.id !== a.collectionId) return c;
        const idx = c.cards.findIndex((card) => rowKey(card) === target);
        if (idx < 0) return c;
        if (a.prev) {
          return {
            ...c,
            updatedAt: ts,
            cards: c.cards.map((card, i) => (i === idx ? { ...a.prev!, id: card.id, ownedUpdatedAt: ts } : card)),
          };
        }
        const removed = [...(c.removed ?? []).filter((r) => r.key !== target), { key: target, at: ts }];
        return { ...c, updatedAt: ts, removed, cards: c.cards.filter((_, i) => i !== idx) };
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
  const slim = stripPrintings(data);
  writeLocal(slim);
  return slim.collections.length ? dbSet('kv', KEY, slim) : dbClear('kv');
}

/** Remove collection data, the cached card-text store, and the GitHub Sync token saved on this device. */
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

  const persistTimer = useRef<number>(0);
  useEffect(() => {
    if (!state.loaded) return;
    if (first.current) { first.current = false; return; }
    window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(() => {
      persistTimer.current = 0;
      void persist(latest.current.data);
    }, 400);
    return () => { window.clearTimeout(persistTimer.current); };
  }, [state.loaded, state.data]);

  useEffect(() => {
    const flush = () => {
      if (persistTimer.current) {
        window.clearTimeout(persistTimer.current);
        persistTimer.current = 0;
      }
      if (latest.current.loaded) void persist(latest.current.data);
    };
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    addEventListener('visibilitychange', onHide);
    addEventListener('pagehide', flush);
    return () => { removeEventListener('visibilitychange', onHide); removeEventListener('pagehide', flush); };
  }, []);

  const azUnownedCount = state.loaded ? unownedAzNames(state.data.collections).length : -1;
  const azCheckedRef = useRef<Set<string>>(new Set());
  const azMountedRef = useRef(true);
  useEffect(() => () => { azMountedRef.current = false; }, []);
  useEffect(() => {
    if (azUnownedCount <= 0) return;
    const t = window.setTimeout(() => {
      const names = unownedAzNames(dataRef.current.collections).filter((n) => !azCheckedRef.current.has(n.toLowerCase()));
      if (!names.length) return;
      for (const n of names) azCheckedRef.current.add(n.toLowerCase());
      getCardInfos(names).then((res) => {
        if (azMountedRef.current) dispatch({ type: 'foldAzCatalog', catalog: catalogCodeMap(res.values()) });
      }).catch(() => undefined);
    }, 4000);
    return () => { window.clearTimeout(t); };
  }, [azUnownedCount]);

  // vc63 (Devin, Dec 25): unmarking an owned card in the Personal Binder asks first; Remove deletes the slot.
  const guardedDispatch = useMemo<Dispatch<Action>>(() => (a) => {
    if (a.type === 'toggle') {
      const col = dataRef.current.collections.find((c) => c.id === a.collectionId);
      if (col && isPersonalBinder(col)) {
        const i = targetRowIndex(col.cards, a.cardId, a.rowKey);
        const card = i >= 0 ? col.cards[i] : undefined;
        if (card?.owned) { askPersonalRemove({ collectionId: col.id, card }); return; }
      }
    }
    dispatch(a);
  }, []);
  const value = useMemo(() => ({ state, dispatch: guardedDispatch, dataRef }), [state, guardedDispatch]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <PersonalRemoveConfirm onRemove={(p) => dispatch({ type: 'removeCard', collectionId: p.collectionId, cardId: p.card.id, rowKey: rowKey(p.card) })} />
    </Ctx.Provider>
  );
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('StoreProvider missing');
  return v;
}

export function shouldAutoSync(): boolean {
  return getAutoSync() && Boolean(getSyncToken());
}
