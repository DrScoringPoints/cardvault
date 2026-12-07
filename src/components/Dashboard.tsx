import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { COLLECTION_WORTH_RULE, collectionWorth, computeStats, money } from '../lib/stats';
import { formatCostToComplete, lowOnly, pricesAsOfText } from '../lib/printings';
import { usePricesUpdating } from '../lib/price-status';
import { pricesAsOf } from '../lib/tcgcsv';
import { go } from '../lib/useHash';
import { demoImport } from '../lib/demo';
import { mergeImport } from '../lib/importer';
import { CollectionTile, Ring, Stat } from './ui';
import { inScope, isStarted, orderedCollectionGroups, readDashboardFilter, readScope, readSetSort, scopeCardCount, writeDashboardFilter, writeScope, writeSetSort, type Scope, type SetSort } from '../lib/dashboard-order';
import type { Collection } from '../lib/types';

export function Dashboard({ onNew, onCheckSets, catalogBusy, listsLeft = 0 }: { onNew: () => void; onCheckSets: () => void; catalogBusy?: boolean; listsLeft?: number }) {
  const { state, dispatch } = useStore();
  const { collections, trunks } = state.data;
  const updating = usePricesUpdating();
  const [asOf, setAsOf] = useState<string | null>(null);
  useEffect(() => { void pricesAsOf().then(setAsOf); }, []);
  const [scope, setScope] = useState<Scope>(readScope);
  const [setSort, setSetSort] = useState<SetSort>(readSetSort);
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

  const statsById = new Map<string, ReturnType<typeof computeStats>>();
  const st = (c: Collection) => { let v = statsById.get(c.id); if (!v) { v = computeStats(c.cards); statsById.set(c.id, v); } return v; };
  const cmp: Record<SetSort, ((a: Collection, b: Collection) => number) | null> = {
    default: null,
    value: (a, b) => st(b).ownedValue - st(a).ownedValue,
    cost: (a, b) => st(b).cost - st(a).cost,
    pct: (a, b) => st(b).owned / (scopeCardCount(b) || 1) - st(a).owned / (scopeCardCount(a) || 1),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  const groups = orderedCollectionGroups(collections, trunks, filter).map((g) => (cmp[setSort] ? { ...g, cols: [...g.cols].sort(cmp[setSort]!) } : g));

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
          <Stat label="Collection worth" value={updating ? 'Updating prices…' : money(worth.value)} sub={<>{`${worth.owned.toLocaleString()} unique owned card${worth.owned === 1 ? '' : 's'}`}{worth.missing ? ` · ${worth.missing} with no price` : ''}{worth.firstFallback ? ` · ${worth.firstFallback} 1st Ed used Unlimited (no 1st price)` : ''}<div title={COLLECTION_WORTH_RULE}>{COLLECTION_WORTH_RULE}</div></>} />
          <Stat label="Cost to complete" value={updating ? 'Updating prices…' : formatCostToComplete(lowOnly({ low: all.cost, high: all.costHigh, ranged: all.costRanged, missing: all.costMissing, includesFirstEdition: all.costIncludesFirstEdition })).text} sub={<>{formatCostToComplete(lowOnly({ low: all.cost, high: all.costHigh, ranged: all.costRanged, missing: all.costMissing, includesFirstEdition: all.costIncludesFirstEdition })).note ? <div className="muted small">{formatCostToComplete(lowOnly({ low: all.cost, high: all.costHigh, ranged: all.costRanged, missing: all.costMissing, includesFirstEdition: all.costIncludesFirstEdition })).note}</div> : null}{all.ownedFirstFallback ? <div className="muted small">{all.ownedFirstFallback === 1 ? '1 owned 1st Ed card has no 1st Edition price; Unlimited used' : `${all.ownedFirstFallback} owned 1st Ed cards have no 1st Edition price; Unlimited used`}</div> : null}<a href="#/needs">See what I need →</a>{asOf && <div className="muted small">{pricesAsOfText(asOf)}</div>}</>} />
        </div>
      </section>
      <div className="filters">
        <input className="input grow" type="search" placeholder="Filter collections…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter collections" />
        <select className="input" value={setSort} onChange={(e) => { const v = e.target.value as SetSort; setSetSort(v); writeSetSort(v); }} aria-label="Sort collections">
          <option value="default">Default order</option>
          <option value="value">Value owned ↓</option>
          <option value="cost">Cost to complete ↓</option>
          <option value="pct">% complete ↓</option>
          <option value="name">Name A–Z</option>
        </select>
        <button className="btn" onClick={onNew}>+ New collection</button>
        <button className="btn" onClick={onCheckSets} disabled={catalogBusy}>{catalogBusy ? 'Checking sets…' : 'Check for new sets'}</button>
      </div>
      {state.notice && (
        <div className="notice ok" role="status">
          {state.notice}
          <button className="btn ghost" onClick={() => dispatch({ type: 'notice', text: null })}>Dismiss</button>
        </div>
      )}
      {groups.map((g) => (
        <section key={g.title} className="group">
          <h2>{g.title}</h2>
          {g.note && <p className="muted small">{g.note}</p>}
          <div className="grid">
            {g.cols.map((c) => <CollectionTile key={c.id} col={c} onOpen={() => go(`/c/${c.id}`)} />)}
          </div>
        </section>
      ))}
    </>
  );
}
