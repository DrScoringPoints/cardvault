import { useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { itemsOf, useFilters, useFiltered, type Item } from '../lib/filter';
import { money } from '../lib/stats';
import { toCsv } from '../lib/csv';
import { CardTable, Empty } from './ui';
import { FilterBar } from './Filters';

/** "Cards I still need" (mode=needs) and cross-collection search (mode=search). */
export function CrossList({ mode, initialQ, onOpen }: { mode: 'needs' | 'search'; initialQ?: string; onOpen: (it: Item) => void }) {
  const { state, dispatch } = useStore();
  const cols = state.data.collections;
  const [f, set] = useFilters({ q: initialQ ?? '', status: mode === 'needs' ? 'needed' : 'all', groupBy: mode === 'needs' ? 'collection' : 'none', sort: mode === 'needs' ? 'sheet' : 'name' });
  const [col, setCol] = useState('');
  const items = useMemo(() => itemsOf(col ? cols.filter((c) => c.id === col) : cols), [cols, col]);
  const shown = useFiltered(items, f);
  const rarities = useMemo(() => [...new Set(items.map((i) => i.card.rarity).filter(Boolean))].sort(), [items]);
  if (!cols.length) return <Empty>Nothing imported yet. <a href="#/data">Import your sheet</a> or load the sample data from the dashboard.</Empty>;

  const needed = shown.filter((x) => !x.card.owned);
  const total = needed.reduce((a, x) => a + (x.card.price ?? 0), 0);
  const exportCsv = () => {
    const rows = [['Collection', 'Card', 'Number', 'Rarity', 'Price'], ...needed.map((x) => [x.col.name, x.card.name, x.card.number, x.card.rarity, x.card.price])];
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = 'cards-i-need.csv'; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <>
      <h1 className="title">{mode === 'needs' ? 'Cards I still need' : 'Search'}</h1>
      <p className="muted small">
        {mode === 'needs' ? 'Everything unchecked across your collections. Tick a card off the moment it lands in your binder.' : 'Search every collection at once.'}
      </p>
      <section className="needs-summary">
        <div><b>{needed.length.toLocaleString()}</b> cards in view</div>
        <div><b>{money(total)}</b> at your sheet's prices</div>
        <select className="input" value={col} onChange={(e) => setCol(e.target.value)} aria-label="Collection">
          <option value="">All collections</option>
          {cols.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="btn" onClick={exportCsv} disabled={!needed.length}>Download CSV</button>
      </section>
      <FilterBar f={f} set={set} rarities={rarities} hideStatus={mode === 'needs'} groupOptions showCollectionGroup />
      <CardTable items={shown} groupBy={f.groupBy} showCollection onOpen={onOpen} onToggle={(it) => dispatch({ type: 'toggle', collectionId: it.col.id, cardId: it.card.id })} />
    </>
  );
}
