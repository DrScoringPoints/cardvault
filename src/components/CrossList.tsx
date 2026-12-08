import { rowKey } from '../lib/row-identity';
import { useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { itemsOf, useFilters, useFiltered, type Item } from '../lib/filter';
import { completionCost, formatCostToComplete, numberFor, priceFor, rarityFor, usesNamePrintings } from '../lib/printings';
import { familyForCollection } from '../lib/reprint-editions';
import { toCsv } from '../lib/csv';
import { CardTable, Empty } from './ui';
import { FilterBar } from './Filters';
import { ShareButton } from './ShareBox';
import { needLines, wantListText } from '../lib/portfolio';
import { inScope, readScope, writeScope, type Scope } from '../lib/dashboard-order';

/** "Cards I still need" (mode=needs) and cross-collection search (mode=search). */
export function CrossList({ mode, initialQ, onOpen }: { mode: 'needs' | 'search'; initialQ?: string; onOpen: (it: Item) => void }) {
  const { state, dispatch } = useStore();
  const [scope, setScope] = useState<Scope>(readScope);
  const cols = useMemo(() => (mode === 'needs' ? inScope(state.data.collections, scope) : state.data.collections), [state.data.collections, scope, mode]);
  const [f, set] = useFilters({ q: initialQ ?? '', status: mode === 'needs' ? 'needed' : 'all', groupBy: mode === 'needs' ? 'collection' : 'none', sort: mode === 'needs' ? 'sheet' : 'name' });
  const [col, setCol] = useState('');
  const items = useMemo(() => itemsOf(col ? cols.filter((c) => c.id === col) : cols), [cols, col]);
  const shown = useFiltered(items, f);
  const rarities = useMemo(() => [...new Set(items.map((i) => i.card.rarity).filter(Boolean))].sort(), [items]);
  if (!cols.length) return <Empty>Nothing imported yet. <a href="#/data">Import your sheet</a> or load the sample data from the dashboard.</Empty>;

  const needed = shown.filter((x) => !x.card.owned);
  const needCost = completionCost(needed.map((x) => x.card));
  const needLabel = formatCostToComplete(needCost, 'to complete');
  const exportCsv = () => {
    const rows = [['Collection', 'Card', 'Number', 'Rarity', 'Price (low)', 'Price (high)'], ...needed.map((x) => {
      const cc = completionCost([x.card]);
      return [x.col.name, x.card.name, numberFor(x.card, x.col), rarityFor(x.card, x.col), cc.low || priceFor(x.card, x.col), cc.high || priceFor(x.card, x.col)];
    })];
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = 'cards-i-need.csv'; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <>
      <h1 className="title">{mode === 'needs' ? 'Cards I still need' : 'Search'}</h1>
      <p className="muted small">
        {mode === 'needs' ? 'Everything unchecked across your collections. Tick a card off the moment it lands in your binder. Cost is a range when a card has more than one priced printing.' : 'Search every collection at once. Tap a card to compare printings and prices.'}
      </p>
      <section className="needs-summary">
        <div><b>{needed.length.toLocaleString()}</b> cards in view</div>
        <div><b>{needLabel.text}</b>{needLabel.note ? <div className="muted small">{needLabel.note}</div> : null}</div>
        <select className="input" value={col} onChange={(e) => setCol(e.target.value)} aria-label="Collection">
          <option value="">All collections</option>
          {cols.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {mode === 'needs' && (
          <div className="seg" role="group" aria-label="Collections counted">
            <button className={scope === 'all' ? 'on' : ''} onClick={() => { setScope('all'); writeScope('all'); }}>All</button>
            <button className={scope === 'started' ? 'on' : ''} onClick={() => { setScope('started'); writeScope('started'); }}>Started only</button>
          </div>
        )}
        <button className="btn" onClick={exportCsv} disabled={!needed.length}>Download CSV</button>
        <ShareButton title="Want list" disabled={!needed.length} text={() => wantListText(`Want list (CardVault) — ${needed.length} cards`, needLines(needed.slice(0, 500)))} />
      </section>
      <FilterBar f={f} set={set} rarities={rarities} hideStatus={mode === 'needs'} groupOptions showCollectionGroup />
      <CardTable items={shown} groupBy={f.groupBy} showCollection onOpen={onOpen} onToggle={(it) => dispatch({ type: 'toggle', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card) })} onSetPrinting={(it, id) => { if (!usesNamePrintings(it.col) && familyForCollection(it.col)) dispatch({ type: 'setOwnedPrinting', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card), printingId: id }); }} onSetEdition={(it, edition) => dispatch({ type: 'setOwnedEdition', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card), edition })} />
    </>
  );
}
