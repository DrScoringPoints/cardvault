import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/useStore';
import { computeStats, money } from '../lib/stats';
import { buildEraDrawers, type VaultEraId } from '../lib/vault-eras';
import { getChibiIconForSet, pickSignatureCard, ygoCroppedImageUrl } from '../lib/vault-icons';
import { getCachedCardId, hydrateCachedCardIds, resolveCardArtId } from '../lib/card-art';
import { go } from '../lib/useHash';
import type { Collection } from '../lib/types';
import { Empty } from './ui';

function Ps2SetTile({ col, artVersion }: { col: Collection; artVersion: number }) {
  const stats = useMemo(() => computeStats(col.cards), [col.cards]);
  const chibi = useMemo(() => getChibiIconForSet(col.setCode), [col.setCode]);
  const sigCard = useMemo(() => (chibi ? null : pickSignatureCard(col)), [chibi, col]);
  const [sigId, setSigId] = useState<number | null>(() => (sigCard ? getCachedCardId(sigCard.name) : null));
  const tileRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (chibi || !sigCard) return;
    const hit = getCachedCardId(sigCard.name);
    if (hit != null) {
      setSigId(hit);
      return;
    }
    const el = tileRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let dead = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void resolveCardArtId(sigCard.name).then((found) => {
          if (!dead && found) setSigId(found);
        });
      },
      { rootMargin: '160px' },
    );
    io.observe(el);
    return () => { dead = true; io.disconnect(); };
  }, [chibi, sigCard, artVersion]);

  const total = stats.total || col.officialCount || 0;
  const pct = total > 0 ? Math.min(100, Math.round((stats.owned / total) * 100)) : 0;
  const code = (col.setCode ?? '').toUpperCase().split('-')[0] || 'SET';

  return (
    <button
      ref={tileRef}
      type="button"
      className={`ps2-tile ${chibi ? 'has-chibi' : ''} ${stats.owned > 0 ? 'is-started' : ''} ${pct >= 100 && total > 0 ? 'is-complete' : ''}`}
      onClick={() => go(`/c/${col.id}`)}
    >
      <div className="ps2-stage">
        {chibi ? (
          <img
            src={chibi.url}
            alt={`${chibi.monster} chibi icon for ${col.name}`}
            className="ps2-chibi-img"
            loading="lazy"
            decoding="async"
          />
        ) : sigId ? (
          <div className="ps2-sig-wrap">
            <img
              src={ygoCroppedImageUrl(sigId)}
              alt={sigCard?.name ?? col.name}
              className="ps2-sig-img"
              loading="lazy"
              decoding="async"
            />
          </div>
        ) : (
          <div className="ps2-emblem" aria-hidden>
            <span className="mono">{code}</span>
          </div>
        )}
        <span className="ps2-code-badge mono">{code}</span>
        {col.isNew && <span className="ps2-new-badge">NEW</span>}
      </div>

      <div className="ps2-info">
        <span className="ps2-name">{col.name}</span>
        <div className="ps2-foot">
          <span className="mono">{stats.owned}/{total}</span>
          <span className="mono gold-text">{stats.ownedValue > 0 ? money(stats.ownedValue) : (col.tcgDate?.slice(0, 4) ?? '')}</span>
        </div>
        <div className="ps2-bar" aria-hidden>
          <span style={{ width: `${pct}%` }} />
        </div>
      </div>
    </button>
  );
}

export function Dashboard({
  onNew,
  onCheckSets,
  catalogBusy,
  listsLeft = 0,
}: {
  onNew: () => void;
  onCheckSets: () => void;
  catalogBusy: boolean;
  listsLeft?: number;
}) {
  const { state } = useStore();
  const [activeEra, setActiveEra] = useState<VaultEraId>('started');
  const [query, setQuery] = useState('');
  const [artVersion, setArtVersion] = useState(0);

  useEffect(() => {
    let dead = false;
    void hydrateCachedCardIds().then(() => { if (!dead) setArtVersion((v) => v + 1); });
    return () => { dead = true; };
  }, []);

  const drawers = useMemo(() => buildEraDrawers(state.data.collections), [state.data.collections]);

  // If user has no started sets yet, default to DM or Modern automatically.
  const effectiveEra: VaultEraId = useMemo(() => {
    const cur = drawers.find((d) => d.era.id === activeEra);
    if (cur && cur.collections.length > 0) return activeEra;
    const firstNonEmpty = drawers.find((d) => d.collections.length > 0);
    return firstNonEmpty?.era.id ?? 'started';
  }, [activeEra, drawers]);

  const activeDrawer = drawers.find((d) => d.era.id === effectiveEra) ?? drawers[0];

  const displayedSets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeDrawer?.collections ?? [];
    return state.data.collections
      .filter((c) => c.kind !== 'binder')
      .filter((c) =>
        c.name.toLowerCase().includes(q) ||
        (c.setCode ?? '').toLowerCase().includes(q) ||
        (c.tcgDate ?? '').includes(q),
      );
  }, [query, activeDrawer, state.data.collections]);

  if (!state.loaded) return <div className="empty">Unlocking collections…</div>;
  if (!state.data.collections.length) {
    return (
      <Empty>
        No collections yet. <button className="btn" onClick={onNew}>Create one</button> or <a href="#/data">import your sheet</a>.
      </Empty>
    );
  }

  return (
    <div className="vault-collections">
      <div className="vault-section-head">
        <div>
          <div className="vault-kicker">DEPOSIT DRAWERS · PS2 MEMORY CARD BROWSER</div>
          <h1 className="title" style={{ margin: 0 }}>Collections</h1>
        </div>
        <div className="vault-section-actions">
          <button type="button" className="btn ghost small" onClick={() => go('/')}>← Vault Door</button>
          <button type="button" className="btn ghost small" disabled={catalogBusy} onClick={onCheckSets}>
            {catalogBusy ? 'Checking…' : 'Check sets'}
          </button>
          <button type="button" className="btn small" onClick={onNew}>+ New</button>
        </div>
      </div>

      {listsLeft > 0 && (
        <div className="notice" style={{ marginBottom: 10 }}>
          Loading {listsLeft} remaining set list{listsLeft === 1 ? '' : 's'} in the background…
        </div>
      )}

      {/* Era Vault Drawer Strip */}
      <div className="era-drawer-rail" role="tablist" aria-label="Yu-Gi-Oh! Era Vault Drawers">
        {drawers.map((d) => {
          if (d.era.id === 'other' && d.collections.length === 0) return null;
          const isOn = !query.trim() && d.era.id === effectiveEra;
          return (
            <button
              key={d.era.id}
              type="button"
              role="tab"
              aria-selected={isOn}
              className={`era-drawer-tab ${isOn ? 'on' : ''}`}
              style={{ '--era-accent': d.era.accent } as React.CSSProperties}
              onClick={() => { setQuery(''); setActiveEra(d.era.id); }}
            >
              <span className="era-handle" aria-hidden />
              <span className="era-tab-label">{d.era.shortLabel}</span>
              <span className="era-tab-count mono">{d.collections.length}</span>
            </button>
          );
        })}
      </div>

      <div className="era-subbar">
        <div className="era-subbar-meta">
          {query.trim() ? (
            <>
              <strong>Search across all eras</strong>
              <span className="muted small"> · {displayedSets.length} match{displayedSets.length === 1 ? '' : 'es'}</span>
            </>
          ) : (
            <>
              <strong>{activeDrawer.era.label}</strong>
              <span className="muted small">
                {' '}· {activeDrawer.era.years} · {activeDrawer.collections.length} set{activeDrawer.collections.length === 1 ? '' : 's'} · {activeDrawer.ownedCards.toLocaleString()} cards owned
              </span>
            </>
          )}
        </div>
        <input
          className="input era-filter-input"
          type="search"
          placeholder="Filter sets or codes (PSV, LOB…)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Filter sets by name or code"
        />
      </div>

      {displayedSets.length === 0 ? (
        <Empty>No sets in this vault drawer match “{query}”.</Empty>
      ) : (
        <div className="ps2-grid" role="list" aria-label={activeDrawer.era.label}>
          {displayedSets.map((col) => (
            <Ps2SetTile key={col.id} col={col} artVersion={artVersion} />
          ))}
        </div>
      )}
    </div>
  );
}
