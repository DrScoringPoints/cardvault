import { useCallback, useEffect, useRef, useState } from 'react';
import { useHash, go } from './lib/useHash';
import type { Item } from './lib/filter';
import { Logo } from './components/ui';
import { Dashboard } from './components/Dashboard';
import { CollectionView } from './components/CollectionView';
import { CrossList } from './components/CrossList';
import { DataPage } from './components/DataPage';
import { CardPage } from './components/CardPage';
import { CardSearch } from './components/CardSearch';
import { BackupBanner } from './components/BackupBanner';
import { NewCollectionModal } from './components/NewCollectionModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { runCatalogSync } from './lib/catalog';
import { shouldAutoSync, useStore } from './lib/useStore';
import { runAutoSync } from './components/SyncSettings';

export function App() {
  const hash = useHash();
  const { state, dispatch, dataRef } = useStore();
  const [newOpen, setNewOpen] = useState(false);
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

  const open = (it: Item) => go(`/card/${encodeURIComponent(it.card.name)}`);
  const [, kind, ...rest] = hash.split('/');
  const arg = rest.join('/');
  const searchQ = kind === 'search' ? decodeURIComponent(arg) : '';
  const cardName = kind === 'card' ? decodeURIComponent(arg) : '';

  return (
    <div className="app">
      <header className="top">
        <a className="brand" href="#/"><Logo /><span>CardVault</span></a>
        <nav aria-label="Main">
          <a href="#/" className={!kind ? 'on' : ''}>Collections</a>
          <a href="#/needs" className={kind === 'needs' ? 'on' : ''}>Need list</a>
          <a href="#/search" className={kind === 'search' || kind === 'card' ? 'on' : ''}>Search</a>
          <a href="#/data" className={kind === 'data' ? 'on' : ''}>Import</a>
        </nav>
        <button className="btn" onClick={() => setNewOpen(true)} aria-label="New collection">+</button>
        <input className="input search" type="search" placeholder="Search all cards…" aria-label="Search all cards" defaultValue={searchQ}
          onKeyDown={(e) => { if (e.key === 'Enter') go(`/search/${encodeURIComponent((e.target as HTMLInputElement).value)}`); }} />
      </header>
      <BackupBanner />
      <main>
        <ErrorBoundary key={hash}>
          {!kind && <Dashboard onNew={() => setNewOpen(true)} onCheckSets={() => void checkSets(true)} catalogBusy={catalogBusy} />}
          {kind === 'c' && <CollectionView key={arg} id={arg} onOpen={open} />}
          {kind === 'needs' && <CrossList key="needs" mode="needs" onOpen={open} />}
          {kind === 'search' && <CardSearch key={`s${searchQ}`} initialQ={searchQ} />}
          {kind === 'card' && <CardPage key={cardName} name={cardName} />}
          {kind === 'data' && <DataPage />}
        </ErrorBoundary>
      </main>
      {newOpen && <NewCollectionModal onClose={() => setNewOpen(false)} />}
      <footer>
        <p>CardVault is an independent, personal-use tracker. Not affiliated with, endorsed by, or sponsored by Konami or any card publisher; all game names and card artwork belong to their owners. Card text, set lists, printings, and art are fetched on demand from the <a href="https://ygoprodeck.com/api-guide/" target="_blank" rel="noreferrer noopener">YGOPRODeck API</a> and cached in your browser. Your collection never leaves this device unless you export a backup or turn on Sync.</p>
      </footer>
    </div>
  );
}
