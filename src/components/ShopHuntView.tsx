import { useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { buildShopHuntList, type ShopHuntRow, type ShopHuntScope } from '../lib/shop-hunt';
import { isStartedSet, VAULT_ERAS, type VaultEraId } from '../lib/vault-eras';
import { money, rarityClass } from '../lib/stats';
import { rowKey } from '../lib/row-identity';
import { playVaultClick } from '../lib/vault-audio';
import { go } from '../lib/useHash';
import { PhoenixShopMap } from './PhoenixShopMap';

const PRICE_CAPS: Array<{ label: string; value: number | null }> = [
  { label: 'Under $1', value: 1 },
  { label: 'Under $5', value: 5 },
  { label: 'Under $10', value: 10 },
  { label: 'Under $25', value: 25 },
  { label: 'All', value: null },
];

export function ShopHuntView() {
  const { state, dispatch } = useStore();
  const [maxPrice, setMaxPrice] = useState<number | null>(5);
  const [scope, setScope] = useState<ShopHuntScope>('started');
  const [era, setEra] = useState<VaultEraId | 'all'>('all');
  const [setId, setSetId] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(80);
  const [view, setView] = useState<'map' | 'list'>('map');

  const startedSets = useMemo(
    () => state.data.collections.filter((c) => c.kind === 'set' && isStartedSet(c)).sort((a, b) => a.name.localeCompare(b.name)),
    [state.data.collections],
  );

  const rows = useMemo(
    () => buildShopHuntList(state.data.collections, state.data.wishlist ?? [], { maxPrice, scope, era, setId, query }),
    [state.data.collections, state.data.wishlist, maxPrice, scope, era, setId, query],
  );

  const totalCost = useMemo(
    () => rows.reduce((sum, r) => sum + (r.price ?? 0), 0),
    [rows],
  );

  const markBought = (row: ShopHuntRow) => {
    if (row.fromWishlist || !row.card || !row.col) {
      go(`/card/${encodeURIComponent(row.name)}`);
      return;
    }
    playVaultClick();
    dispatch({
      type: 'toggle',
      collectionId: row.collectionId,
      cardId: row.cardId,
      rowKey: rowKey(row.card),
    });
    dispatch({ type: 'notice', text: `Marked "${row.name}" owned in ${row.collectionName}!` });
  };

  const shown = rows.slice(0, limit);

  return (
    <div className="shophunt-page">
      <div className="vault-brass-tabs shophunt-view-tabs" role="tablist" aria-label="Shop Hunt views">
        <button type="button" role="tab" aria-selected={view === 'map'} className={`vault-brass-tab ${view === 'map' ? 'is-active' : ''}`}
          onClick={() => { playVaultClick(); setView('map'); }}>PHOENIX MAP</button>
        <button type="button" role="tab" aria-selected={view === 'list'} className={`vault-brass-tab ${view === 'list' ? 'is-active' : ''}`}
          onClick={() => { playVaultClick(); setView('list'); }}>HUNT LIST</button>
      </div>

      {view === 'map' && <PhoenixShopMap />}

      {view === 'list' && (<>
      <section className="shophunt-hero">
        <div className="shophunt-hero-top">
          <div>
            <span className="shophunt-kicker">CARD SHOP CHECKLIST</span>
            <h1>Shop Hunt Mode</h1>
          </div>
          <div className="shophunt-summary">
            <strong className="mono">{rows.length.toLocaleString()} holes</strong>
            <span className="mono">{money(totalCost)} est.</span>
          </div>
        </div>

        {/* Scope Toggle */}
        <div className="shophunt-pills" role="group" aria-label="Hunt scope">
          <button
            type="button"
            className={`sh-pill ${scope === 'started' ? 'on' : ''}`}
            onClick={() => { setScope('started'); setLimit(80); }}
          >
            Started Sets ({startedSets.length})
          </button>
          <button
            type="button"
            className={`sh-pill ${scope === 'wishlist' ? 'on' : ''}`}
            onClick={() => { setScope('wishlist'); setSetId(''); setLimit(80); }}
          >
            Wishlists ({(state.data.wishlist ?? []).filter((w) => !w.deleted).length})
          </button>
          <button
            type="button"
            className={`sh-pill ${scope === 'all' ? 'on' : ''}`}
            onClick={() => { setScope('all'); setLimit(80); }}
          >
            All Sets
          </button>
        </div>

        {/* Price Cap Pills */}
        <div className="shophunt-pills" role="group" aria-label="Max price cap">
          {PRICE_CAPS.map((cap) => (
            <button
              key={cap.label}
              type="button"
              className={`sh-pill sh-cap ${maxPrice === cap.value ? 'on' : ''}`}
              onClick={() => { playVaultClick(); setMaxPrice(cap.value); setLimit(80); }}
            >
              {cap.label}
            </button>
          ))}
        </div>

        {/* Era / Set / Quick Search Filters */}
        <div className="shophunt-filters">
          <input
            type="search"
            className="input sh-search"
            placeholder="Filter card name, code, or set…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {scope !== 'wishlist' && (
            <>
              <select
                className="input sh-select"
                aria-label="Filter by Era"
                value={era}
                onChange={(e) => { setEra(e.target.value as VaultEraId | 'all'); setSetId(''); }}
              >
                <option value="all">All Eras</option>
                {VAULT_ERAS.map((e) => (
                  <option key={e.id} value={e.id}>{e.label}</option>
                ))}
              </select>
              {scope === 'started' && startedSets.length > 0 && (
                <select
                  className="input sh-select"
                  aria-label="Filter by Started Set"
                  value={setId}
                  onChange={(e) => setSetId(e.target.value)}
                >
                  <option value="">All Started Sets</option>
                  {startedSets.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              )}
            </>
          )}
        </div>
      </section>

      {/* Missing Cards Hunt List */}
      <section className="shophunt-list">
        {!shown.length ? (
          <div className="panel">
            <div className="empty">
              No missing cards match this cap and filter. Try raising the price cap or switching scope.
            </div>
          </div>
        ) : (
          <>
            {shown.map((row) => (
              <div key={row.key} className="sh-row">
                <button
                  type="button"
                  className="sh-row-main"
                  onClick={() => go(`/card/${encodeURIComponent(row.name)}`)}
                >
                  <div className="sh-row-name">{row.name}</div>
                  <div className="sh-row-meta">
                    <span className="mono">{row.number || row.setCode}</span>
                    {row.rarity && <span className={`chip ${rarityClass(row.rarity)}`}>{row.rarity}</span>}
                    <span className="sh-row-set">{row.collectionName}</span>
                  </div>
                </button>
                <div className="sh-row-actions">
                  <span className="sh-price mono">{row.price != null ? money(row.price) : '—'}</span>
                  <button
                    type="button"
                    className="btn sh-buy-btn"
                    onClick={() => markBought(row)}
                  >
                    {row.fromWishlist ? 'Open' : '✓ Bought'}
                  </button>
                </div>
              </div>
            ))}
            {rows.length > shown.length && (
              <button
                type="button"
                className="btn sh-more-btn"
                onClick={() => setLimit((n) => n + 100)}
              >
                Show more ({rows.length - shown.length} remaining)
              </button>
            )}
          </>
        )}
      </section>
      </>)}
    </div>
  );
}
