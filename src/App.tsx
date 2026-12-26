import { useCallback, useEffect, useRef, useState } from 'react';
import { useHash, go } from './lib/useHash';
import type { Item } from './lib/filter';
import { BindersView } from './components/BindersView';
import { Dashboard } from './components/Dashboard';
import { VaultHub } from './components/VaultHub';
import { VaultSplash } from './components/VaultSplash';
import { CollectionView } from './components/CollectionView';
import { CrossList } from './components/CrossList';
import { DataPage } from './components/DataPage';
import { CardPage } from './components/CardPage';
import { CardSearch } from './components/CardSearch';
import { NewCollectionModal } from './components/NewCollectionModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { runCatalogSync } from './lib/catalog';
import { shouldAutoSync, useStore } from './lib/useStore';
import { runAutoSync } from './components/SyncSettings';
import { hydrateCollectionPrintings, needsPrintingHydration } from './lib/hydrate-printings';
import { pickOwned } from './lib/types';
import { carryOwnedByRow } from './lib/row-identity';
import { pricesBusyNow, trackPrices } from './lib/price-status';
import { attachSetCards, cardsFromSetInfo } from './lib/catalog';
import { getCardsInSet } from './lib/ygo';
import { setListNeedsReload } from './lib/stats';
import { buildSnapshot, localDay } from './lib/portfolio';
import { Portfolio } from './components/Portfolio';
import { Wishlist } from './components/Wishlist';
import { BoxCheck } from './components/BoxCheck';
import { GlobalSearchBar } from './components/GlobalSearchBar';
import { ScanButton } from './components/ScanButton';
import { ScanToast } from './components/ScanToast';
import { Top25View } from './components/Top25View';
import { ShopHuntView } from './components/ShopHuntView';
import { useVaultAudio } from './lib/vault-audio';
import { cardPagePath } from './lib/card-page-path';
import { numberFor, rarityFor } from './lib/printings';

/** vc58: a stray % in a hash (e.g. a hand-typed name) must never throw and blank the app. */
export function safeDecode(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

function subScreenTitle(kind: string): string {
  switch (kind) {
    case 'collections': return 'Collections';
    case 'top25': return 'Top 25';
    case 'portfolio': return 'Portfolio';
    case 'binders': return 'Binders';
    case 'shop-hunt': return 'Shop Hunt';
    case 'wishlist': return 'Wishlists';
    case 'needs': return 'Need List';
    case 'boxcheck': return 'Box Check';
    case 'search': return 'Scanner';
    case 'card': return 'Card Details';
    case 'c': return 'Vault Set';
    case 'data': return 'Settings';
    default: return 'CardVault';
  }
}

export function App() {
  const hash = useHash();
  const { state, dispatch, dataRef } = useStore();
  const [newOpen, setNewOpen] = useState(false);
  const [replayToken, setReplayToken] = useState(0);
  const { enabled: audioOn, toggle: toggleAudio, playClick } = useVaultAudio();
  const [catalogBusy, setCatalogBusy] = useState(false);
  const catalogOnce = useRef(false);
  const syncTimer = useRef<number>(0);
  const skipSync = useRef(true);

  const checkSets = useCallback(async (force: boolean) => {
    setCatalogBusy(true);
    try {
      const res = await runCatalogSync(dataRef.current, force);
      if (res.changed) dispatch({ type: 'replace', data: res.data });
      if (res.notice) dispatch({ type: 'notice', text: res.notice });
      else if (force && !res.newlyFlagged) dispatch({ type: 'notice', text: 'No new main or side booster sets right now.' });
    } catch (e) {
      dispatch({ type: 'notice', text: (e as Error).message });
    } finally { setCatalogBusy(false); }
  }, [dataRef, dispatch]);

  useEffect(() => {
    if (!state.loaded || catalogOnce.current) return;
    catalogOnce.current = true;
    void checkSets(false).then(async () => {
      if (!shouldAutoSync()) return;
      try { await runAutoSync(() => dataRef.current, (d) => dispatch({ type: 'applyRemote', data: d })); }
      catch (e) { dispatch({ type: 'notice', text: (e as Error).message }); }
    });
  }, [state.loaded, checkSets, dataRef, dispatch]);

  const hydrateKey = state.data.collections.map((c) => `${c.id}:${c.cards.length}:${c.cardsLoaded ? 1 : 0}`).join('|');
  useEffect(() => {
    if (!state.loaded) return;
    let dead = false;
    const t = window.setTimeout(() => {
      void trackPrices((async () => {
        for (const col of dataRef.current.collections) {
          if (dead || !needsPrintingHydration(col)) continue;
          try {
            const cards = await hydrateCollectionPrintings(col);
            if (dead || !cards) continue;
            const latest = dataRef.current.collections.find((c) => c.id === col.id);
            if (!latest || latest.cards.length !== cards.length) continue;
            // Pair rows by stable key (set code + name), not the array id: duplicate ids after a sync with an older copy
            // made this copy a ghost row's owned fields onto a different card.
            const merged = carryOwnedByRow(cards, latest.cards, pickOwned);
            dispatch({ type: 'setCards', collectionId: col.id, cards: merged });
            // Yield so user taps and scrolling always stay responsive between collections.
            await new Promise((r) => setTimeout(r, 0));
          } catch { /* keep listed prices until a later open */ }
        }
      })());
    }, 250);
    return () => { dead = true; window.clearTimeout(t); };
  }, [state.loaded, hydrateKey, dataRef, dispatch]);

  useEffect(() => {
    if (!state.loaded) return;
    if (skipSync.current) { skipSync.current = false; return; }
    if (!shouldAutoSync()) return;
    window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => {
      runAutoSync(() => dataRef.current, (d) => dispatch({ type: 'applyRemote', data: d }))
        .catch((e: Error) => dispatch({ type: 'notice', text: e.message }));
    }, 8000);
    return () => window.clearTimeout(syncTimer.current);
  }, [state.data.updatedAt, state.loaded, dataRef, dispatch]);

  // Load every catalog set's card list in the background (cached), so totals and cost to complete cover all collections.
  const listsOnce = useRef(false);
  const [listsLeft, setListsLeft] = useState(0);
  useEffect(() => {
    if (!state.loaded || listsOnce.current) return;
    listsOnce.current = true;
    let dead = false;
    void (async () => {
      await new Promise((r) => setTimeout(r, 3000));
      const todo = dataRef.current.collections.filter((c) => c.kind === 'set' && setListNeedsReload(c)).map((c) => c.id);
      if (!todo.length) return;
      setListsLeft(todo.length);
      const BATCH = 8;
      let pending: Array<{ collectionId: string; cards: import('./lib/types').Card[] }> = [];
      let done = 0;
      const flush = () => {
        if (pending.length) {
          dispatch({ type: 'setCardsBatch', items: pending });
          pending = [];
        }
        setListsLeft(Math.max(0, todo.length - done));
      };
      for (const id of todo) {
        if (dead) return;
        const col = dataRef.current.collections.find((c) => c.id === id);
        if (col && setListNeedsReload(col)) {
          try {
            const infos = await getCardsInSet(col.name);
            const latest = dataRef.current.collections.find((c) => c.id === id);
            if (latest && infos.length) {
              pending.push({ collectionId: id, cards: attachSetCards(latest, cardsFromSetInfo(infos, latest.name, latest.setCode ?? '', id)).cards });
            }
          } catch { /* offline: try next launch */ }
        }
        done++;
        if (pending.length >= BATCH || done === todo.length) {
          flush();
          await new Promise((r) => setTimeout(r, 250));
        }
      }
    })();
    return () => { dead = true; };
  }, [state.loaded, dataRef, dispatch]);

  // Save today's worth snapshot on launch and after a sync or edit (once per local day; same-day updates if the figure changes).
  const snapTimer = useRef<number>(0);
  const [priceTick, setPriceTick] = useState(0);
  useEffect(() => {
    if (!state.loaded || !state.data.collections.length) return;
    const capture = () => {
      const d = dataRef.current;
      if (d.collections.some((c) => c.cards.some((x) => x.owned && (x.basis == null || !x.addedAt))) || !d.gainsSince) dispatch({ type: 'seedBasis', day: localDay() });
      const cur = dataRef.current;
      const next = buildSnapshot(cur.collections, cur.snapshots, cur.priceMarks);
      if (next) dispatch({ type: 'snapshot', ...next });
    };
    const busy = listsLeft > 0 || pricesBusyNow();
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(() => {
      capture();
      if (listsLeft > 0 || pricesBusyNow()) setPriceTick((n) => n + 1);
    }, busy ? 1500 : 300);
    return () => window.clearTimeout(snapTimer.current);
  }, [state.loaded, state.data.updatedAt, listsLeft, priceTick, dataRef, dispatch]);

  // Sticky group bars sit right under the sticky app header, whatever height it wraps to.
  const topRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = topRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    // On short screens (a phone in landscape) the header is not sticky, so group bars stick to the very top.
    const set = () => {
      const sticky = getComputedStyle(el).position === 'sticky';
      document.documentElement.style.setProperty('--top-h', sticky ? `${Math.ceil(el.getBoundingClientRect().height)}px` : '0px');
    };
    const ro = new ResizeObserver(set);
    ro.observe(el);
    addEventListener('resize', set);
    return () => { ro.disconnect(); removeEventListener('resize', set); };
  }, []);

  const open = (it: Item) => go(cardPagePath(it.card.name, numberFor(it.card, it.col), rarityFor(it.card, it.col)));
  const [path, qs] = hash.split('?');
  const [, kind, ...rest] = path.split('/');
  const arg = rest.join('/');
  const qsParams = new URLSearchParams(qs ?? '');
  const filterQ = qsParams.get('q') ?? '';
  const focusKey = qsParams.get('focus') ?? '';
  const letterParam = qsParams.get('letter') ?? '';
  const eraParam = qsParams.get('era') ?? '';
  const searchQ = kind === 'search' ? safeDecode(arg) : '';
  const scanCode = kind === 'card' ? new URLSearchParams(qs ?? '').get('scan') ?? '' : '';
  const cardName = kind === 'card' ? safeDecode(arg) : '';
  const printCode = kind === 'card' ? qsParams.get('code') ?? '' : '';
  const printRarity = kind === 'card' ? qsParams.get('rarity') ?? '' : '';

  const isHome = !kind;

  return (
    <div className={`app vault-theme ${isHome ? 'is-vault-home' : 'is-vault-sub'}`}>
      <VaultSplash loaded={state.loaded} listsLeft={listsLeft} replayToken={replayToken} />
      {isHome && (
        <div className="vault-home-search-row global-search-row">
          <GlobalSearchBar showScan />
          {/* vc58: the host must NOT be [hidden]: that also hid the scan result bar (notes + closest-match suggestions) on Vault Home. CSS hides only its button. */}
          <span className="global-search-scan-host"><ScanButton /></span>
        </div>
      )}
      {!isHome && (
        <header className="top vault-sub-header" ref={topRef}>
          <button
            type="button"
            className="vault-back-btn"
            onClick={() => { playClick(); go('/'); }}
            aria-label="Back to Vault Game Menu"
          >
            ← Vault
          </button>
          <span className="vault-sub-title">{subScreenTitle(kind)}</span>
          <div className="vault-sub-actions">
            <button
              type="button"
              className={`vault-mini-btn ${audioOn ? 'is-on' : ''}`}
              onClick={toggleAudio}
              aria-label={audioOn ? 'Mute vault audio' : 'Enable vault audio'}
            >
              {audioOn ? '🔊' : '🔇'}
            </button>
            <ScanButton />
            {kind === 'collections' && (
              <button className="vault-mini-btn vault-header-new" onClick={() => setNewOpen(true)} aria-label="New collection">＋</button>
            )}
          </div>
          <div className="vault-sub-search-row global-search-row">
            <GlobalSearchBar />
          </div>
          <ScanToast />
        </header>
      )}
            <main className={isHome ? 'vault-home-main' : ''}>
        <ErrorBoundary key={hash}>
          {isHome && <VaultHub onNew={() => setNewOpen(true)} onReplayIntro={() => setReplayToken((n) => n + 1)} />}
          {kind === 'collections' && <Dashboard onNew={() => setNewOpen(true)} onCheckSets={() => void checkSets(true)} catalogBusy={catalogBusy} listsLeft={listsLeft} initialEra={eraParam || undefined} />}
          {kind === 'top25' && <Top25View />}
          {kind === 'binders' && <BindersView />}
          {kind === 'portfolio' && <Portfolio />}
          {kind === 'shop-hunt' && <ShopHuntView />}
          {kind === 'wishlist' && <Wishlist />}
          {kind === 'boxcheck' && <BoxCheck />}
          {kind === 'c' && <CollectionView key={`${arg}:${filterQ}:${letterParam}`} id={arg} initialQ={filterQ} initialLetter={letterParam} focusKey={focusKey} onOpen={open} />}
          {kind === 'needs' && <CrossList key="needs" mode="needs" onOpen={open} />}
          {kind === 'search' && <CardSearch key={`s${searchQ}`} initialQ={searchQ} />}
          {kind === 'card' && <CardPage key={`${cardName}:${scanCode}:${printCode}:${printRarity}`} name={cardName} scan={scanCode} code={printCode} rarity={printRarity} />}
          {kind === 'data' && <DataPage />}
        </ErrorBoundary>
      </main>
      {newOpen && <NewCollectionModal onClose={() => setNewOpen(false)} />}
      {isHome && <ScanToast />}
      {kind === 'data' && (
        <footer>
          <p>CardVault is an independent, personal-use tracker. Not affiliated with, endorsed by, or sponsored by Konami or any card publisher; all game names and card artwork belong to their owners. Card text, set lists, printings, and art are fetched on demand from the <a href="https://ygoprodeck.com/api-guide/" target="_blank" rel="noreferrer noopener">YGOPRODeck API</a> and cached on this device. Your collection never leaves this device unless you export a backup or turn on Sync.</p>
        </footer>
      )}
    </div>
  );
}
