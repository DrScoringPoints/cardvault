import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/useStore';
import { COLLECTION_WORTH_RULE, collectionWorth, computeStats, money } from '../lib/stats';
import { formatCostToComplete, lowOnly, pricesAsOfText } from '../lib/printings';
import { usePricesUpdating } from '../lib/price-status';
import { pricesAsOf } from '../lib/tcgcsv';
import { go } from '../lib/useHash';
import { demoImport } from '../lib/demo';
import { mergeImport } from '../lib/importer';
import { CollectionTile, Ring, Stat } from './ui';
import { BROWSE_SORTS, COL_GROUPS, createScrollMemory, ERAS, PROGRESS_FILTERS, collectionGroupId, filterBrowse, inScope, isStarted, pinThenSort, readDashboardFilter, readScope, readSetSort, scopeCardCount, writeDashboardFilter, writeScope, type ColGroupId, type EraId, type ProgressId, type Scope } from '../lib/dashboard-order';
import type { BrowseSort, BrowseView, Collection } from '../lib/types';

export function Dashboard({ onNew, onCheckSets, catalogBusy, listsLeft = 0 }: { onNew: () => void; onCheckSets: () => void; catalogBusy?: boolean; listsLeft?: number }) {
  const { state, dispatch } = useStore();
  const { collections } = state.data;
  const updating = usePricesUpdating();
  const [asOf, setAsOf] = useState<string | null>(null);
  useEffect(() => { void pricesAsOf().then(setAsOf); }, []);
  const [scope, setScope] = useState<Scope>(readScope);
  const browse = state.data.browse ?? {};
  const sort: BrowseSort = browse.sort ?? 'newest';
  const view: BrowseView = browse.view ?? 'grid';
  const pins = browse.pins ?? [];
  const recents = browse.recents ?? [];
  const [group, setGroup] = useState<ColGroupId | ''>('');
  const [era, setEra] = useState<EraId | ''>('');
  const [progress, setProgress] = useState<ProgressId | ''>('');
  const [showTop, setShowTop] = useState(false);
  const scoped = useMemo(() => inScope(collections, scope), [collections, scope]);
  const all = useMemo(() => {
    const s = computeStats(scoped.flatMap((c) => c.cards));
    const total = scoped.reduce((n, c) => n + scopeCardCount(c), 0);
    return { ...s, total, pct: total ? (s.owned / total) * 100 : 0 };
  }, [scoped]);
  const unloaded = scoped.filter((c) => c.kind === 'set' && c.officialCount && c.cards.length < c.officialCount).length;
  const startedCount = useMemo(() => collections.filter(isStarted).length, [collections]);
  const worth = useMemo(() => collectionWorth(collections), [collections]);
  const [filter, setFilter] = useState(readDashboardFilter);
  useEffect(() => { writeDashboardFilter(filter); }, [filter]);
  useEffect(() => {
    if (browse.sort) return;
    const old = readSetSort();
    const map: Record<string, BrowseSort> = { value: 'value', pct: 'most', name: 'az', default: 'newest', cost: 'value' };
    if (old && old !== 'default') dispatch({ type: 'setBrowse', patch: { sort: map[old] ?? 'newest' } });
  }, [browse.sort, dispatch]);
  const scrollMem = useRef<ReturnType<typeof createScrollMemory> | undefined>(undefined);
  if (!scrollMem.current) scrollMem.current = createScrollMemory(sessionStorage);
  useEffect(() => {
    const mem = scrollMem.current!;
    const y = mem.read();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
    const onScroll = () => { mem.track(window.scrollY); setShowTop(window.scrollY > 400); };
    const onLeave = () => mem.leave(window.scrollY);
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('hashchange', onLeave);
    return () => { removeEventListener('scroll', onScroll); removeEventListener('hashchange', onLeave); };
  }, []);

  if (!state.loaded) return <div className="empty">Loading…</div>;
  if (!collections.length) {
    return (
      <section className="hero">
        <h1>Your collection, <span className="grad">leveled up</span>.</h1>
        <p>Track binders and sets, see completion at a glance, and keep a live "cards I still need" list. Everything stays on this device. No account, no tracking.</p>
        <div className="hero-actions">
          <button className="btn primary" onClick={() => go('/data')}>Import from my spreadsheet</button>
          <button className="btn" onClick={() => dispatch({ type: 'replace', data: mergeImport(state.data, demoImport(), false) })}>Try with sample data</button>
          <button className="btn" onClick={onNew}>New collection</button>
        </div>
        <ul className="hero-points">
          <li>📥 Import CSV / XLSX exports of your sheet tabs</li>
          <li>📚 Built-in main and side booster catalog</li>
          <li>🛒 Shopping list of what you still need</li>
          <li>🔍 Search any card for printings and prices</li>
        </ul>
      </section>
    );
  }

  const visible = pinThenSort(filterBrowse(collections, { group, era, progress, q: filter }), pins, sort, recents);
  const recentCols = recents.map((r) => collections.find((c) => c.id === r.id)).filter((c): c is Collection => !!c);
  const groupsPresent = COL_GROUPS.filter((g) => collections.some((c) => collectionGroupId(c) === g.id));
  const openCol = (id: string) => { scrollMem.current?.leave(window.scrollY); dispatch({ type: 'touchRecent', id }); go(`/c/${id}`); };
  const setSort = (v: BrowseSort) => dispatch({ type: 'setBrowse', patch: { sort: v } });
  const setView = (v: BrowseView) => dispatch({ type: 'setBrowse', patch: { view: v } });

  return (
    <>
      <section className="summary">
        <Ring pct={all.pct} size={110} />
        <div className="stats">
          <Stat label="Cards owned" value={`${all.owned.toLocaleString()} / ${all.total.toLocaleString()}`} sub={<>
            {scope === 'all' ? `All ${collections.length} collections` : `${startedCount} started collections`}
            <div className="seg small-seg" role="group" aria-label="Collections counted">
              <button className={scope === 'all' ? 'on' : ''} onClick={() => { setScope('all'); writeScope('all'); }}>All</button>
              <button className={scope === 'started' ? 'on' : ''} onClick={() => { setScope('started'); writeScope('started'); }}>Started only</button>
            </div>
            {(unloaded > 0 || listsLeft > 0) && <div className="muted small">Loading card lists for {Math.max(unloaded, listsLeft)} sets — cost to complete fills in as they load.</div>}
          </>} />
          <Stat label="Collection worth" value={money(worth.value)} sub={<>{updating && <div className="muted small">Updating prices… totals include cards already priced.</div>}{`${worth.owned.toLocaleString()} unique owned card${worth.owned === 1 ? '' : 's'}`}{worth.missing ? ` · ${worth.missing} with no price` : ''}{worth.firstFallback ? ` · ${worth.firstFallback} 1st Ed used Unlimited (no 1st price)` : ''}<div title={COLLECTION_WORTH_RULE}>{COLLECTION_WORTH_RULE}</div></>} />
          <Stat label="Cost to complete" value={formatCostToComplete(lowOnly({ low: all.cost, high: all.costHigh, ranged: all.costRanged, missing: all.costMissing, includesFirstEdition: all.costIncludesFirstEdition })).text} sub={<>{updating && <div className="muted small">Updating prices…</div>}{formatCostToComplete(lowOnly({ low: all.cost, high: all.costHigh, ranged: all.costRanged, missing: all.costMissing, includesFirstEdition: all.costIncludesFirstEdition })).note ? <div className="muted small">{formatCostToComplete(lowOnly({ low: all.cost, high: all.costHigh, ranged: all.costRanged, missing: all.costMissing, includesFirstEdition: all.costIncludesFirstEdition })).note}</div> : null}{all.ownedFirstFallback ? <div className="muted small">{all.ownedFirstFallback === 1 ? '1 owned 1st Ed card has no 1st Edition price; Unlimited used' : `${all.ownedFirstFallback} owned 1st Ed cards have no 1st Edition price; Unlimited used`}</div> : null}<a href="#/needs">See what I need →</a>{asOf && <div className="muted small">{pricesAsOfText(asOf)}</div>}</>} />
        </div>
      </section>
      <div className="filters">
        <input className="input grow" type="search" placeholder="Filter collections…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter collections" />
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value as BrowseSort)} aria-label="Sort collections">
          {BROWSE_SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <div className="seg" role="group" aria-label="Layout">
          <button className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')}>Grid</button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
        </div>
        <button className="btn" onClick={onNew}>+ New collection</button>
        <button className="btn" onClick={onCheckSets} disabled={catalogBusy}>{catalogBusy ? 'Checking sets…' : 'Check for new sets'}</button>
      </div>
      <div className="chip-row" role="group" aria-label="Collection type">
        <button className={`chip-filter ${!group ? 'on' : ''}`} onClick={() => setGroup('')}>All</button>
        {groupsPresent.map((g) => (
          <button key={g.id} className={`chip-filter ${group === g.id ? 'on' : ''}`} onClick={() => setGroup(g.id)}>{g.label}</button>
        ))}
      </div>
      <div className="chip-row" role="group" aria-label="Progress">
        <button className={`chip-filter ${!progress ? 'on' : ''}`} onClick={() => setProgress('')}>Any progress</button>
        {PROGRESS_FILTERS.map((g) => (
          <button key={g.id} className={`chip-filter ${progress === g.id ? 'on' : ''}`} onClick={() => setProgress(g.id)}>{g.label}</button>
        ))}
      </div>
      <div className="chip-row" role="group" aria-label="Era">
        <button className={`chip-filter ${!era ? 'on' : ''}`} onClick={() => setEra('')}>All eras</button>
        {ERAS.map((g) => (
          <button key={g.id} className={`chip-filter ${era === g.id ? 'on' : ''}`} onClick={() => setEra(g.id)}>{g.label}</button>
        ))}
      </div>
      {state.notice && (
        <div className="notice ok" role="status">
          {state.notice}
          <button className="btn ghost" onClick={() => dispatch({ type: 'notice', text: null })}>Dismiss</button>
        </div>
      )}
      {recentCols.length > 0 && (
        <section className="group">
          <h2>Recently viewed</h2>
          <div className="recent-strip">
            {recentCols.map((c) => (
              <button key={c.id} type="button" className="recent-chip" onClick={() => openCol(c.id)}>
                <span className="mono">{c.setCode || '—'}</span>
                <span className="tile-name">{c.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="group">
        <h2 className="muted">{visible.length} collection{visible.length === 1 ? '' : 's'}</h2>
        <div className={view === 'list' ? 'grid list-grid' : 'grid'}>
          {visible.map((c) => (
            <CollectionTile
              key={c.id}
              col={c}
              compact={view === 'list'}
              pinned={pins.includes(c.id)}
              onTogglePin={() => dispatch({ type: 'togglePin', id: c.id })}
              onOpen={() => openCol(c.id)}
            />
          ))}
        </div>
        {!visible.length && <p className="empty">No collections match these filters.</p>}
      </section>
      {showTop && (
        <button type="button" className="back-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>Back to top</button>
      )}
    </>
  );
}
