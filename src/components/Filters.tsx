import type { FilterState, Sort, Status } from '../lib/filter';

export function FilterBar({ f, set, rarities, hideStatus, groupOptions, showCollectionGroup, tempSort }: {
  f: FilterState; set: (p: Partial<FilterState>) => void; rarities: string[]; hideStatus?: boolean;
  groupOptions?: boolean; showCollectionGroup?: boolean; tempSort?: boolean;
}) {
  return (
    <div className="filters">
      <input className="input grow" type="search" placeholder="Search name, number, set…" value={f.q} onChange={(e) => set({ q: e.target.value })} aria-label="Search cards" />
      {!hideStatus && (
        <div className="seg" role="group" aria-label="Status">
          {(['all', 'needed', 'owned'] as Status[]).map((s) => (
            <button key={s} className={f.status === s ? 'on' : ''} onClick={() => set({ status: s })}>{s === 'all' ? 'All' : s === 'needed' ? 'Needed' : 'Owned'}</button>
          ))}
        </div>
      )}
      <select className="input" value={f.rarity} onChange={(e) => set({ rarity: e.target.value })} aria-label="Rarity">
        <option value="">All rarities</option>
        {rarities.map((r) => <option key={r}>{r}</option>)}
      </select>
      <select
        className={'input sort-select' + (tempSort ? ' is-temp' : '')}
        value={f.sort}
        onChange={(e) => set({ sort: e.target.value as Sort })}
        aria-label="Sort cards (temporary)"
        data-temp-sort={tempSort ? 'true' : 'false'}
        title={tempSort ? 'Temporary sort (resets when you leave; change default in Settings)' : 'Sort cards for this visit (change default in Settings)'}
      >
        <option value="number">Set number</option>
        <option value="rarity-desc">Rarity (highest first)</option>
        <option value="price-desc">Price high → low</option>
        <option value="price-asc">Price low → high</option>
        <option value="name">Name A–Z</option>
        <option value="sheet">Sheet order</option>
        <option value="added-desc">Date added (newest)</option>
      </select>
      {groupOptions && (
        <select className="input" value={f.groupBy} onChange={(e) => set({ groupBy: e.target.value as FilterState['groupBy'] })} aria-label="Group by">
          <option value="none">No grouping</option>
          <option value="set">Group by set/pack</option>
          <option value="rarity">Group by rarity</option>
          {showCollectionGroup && <option value="collection">Group by collection</option>}
        </select>
      )}
    </div>
  );
}
