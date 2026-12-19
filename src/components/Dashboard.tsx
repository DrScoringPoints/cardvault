import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/useStore';
import { computeStats, money } from '../lib/stats';
import { buildEraDrawers, type VaultEraId } from '../lib/vault-eras';
import { getChibiIconForSet, pickSignatureCard, ygoCroppedImageUrl } from '../lib/vault-icons';
import { getCachedCardId, hydrateCachedCardIds, resolveCardArtId } from '../lib/card-art';
import { go } from '../lib/useHash';
import { playCardFlip, playVaultClick } from '../lib/vault-audio';
import type { Collection } from '../lib/types';
import { Empty } from './ui';

function VelvetSetBay({ col, artVersion }: { col: Collection; artVersion: number }) {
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
      className={`velvet-bay ps2-tile ${chibi ? 'has-chibi' : ''} ${stats.owned > 0 ? 'is-started' : ''} ${pct >= 100 && total > 0 ? 'is-complete' : ''}`}
      onClick={() => { playCardFlip(); go(`/c/${col.id}`); }}
    >
      <div className="velvet-bay-stage">
        {chibi ? (
          <img
            src={chibi.url}
            alt={`${chibi.monster} chibi icon for ${col.name}`}
            className="velvet-chibi-img"
            loading="lazy"
            decoding="async"
          />
        ) : sigId ? (
          <div className="velvet-sig-wrap">
            <img
              src={ygoCroppedImageUrl(sigId)}
              alt={sigCard?.name ?? col.name}
              className="velvet-sig-img"
              loading="lazy"
              decoding="async"
            />
          </div>
        ) : (
          <div className="velvet-emblem" aria-hidden>
            <span className="mono">{code}</span>
          </div>
        )}
        {col.isNew && <span className="velvet-new-badge">NEW</span>}
      </div>

      {/* Engraved Brass Set-Code Plaque */}
      <div className="velvet-brass-plaque">
        <span className="velvet-brass-code mono">{code}</span>
      </div>

      {/* Glowing golden progress arc/bar */}
      <div className="velvet-progress-glow" aria-hidden>
        <span style={{ width: `${Math.max(pct, stats.owned > 0 ? 8 : 0)}%` }} />
      </div>

      <div className="velvet-bay-meta">
        <span className="velvet-set-name">{col.name}</span>
        <div className="velvet-set-foot">
          <span className="mono">{stats.owned}/{total}</span>
          <span className="mono gold-text">{stats.ownedValue > 0 ? money(stats.ownedValue) : (col.tcgDate?.slice(0, 4) ?? '')}</span>
        </div>
      </div>
    </button>
  );
}

export function Dashboard({
  onNew,
  onCheckSets,
  catalogBusy,
  initialEra,
}: {
  onNew: () => void;
  onCheckSets: () => void;
  catalogBusy: boolean;
  listsLeft?: number;
  initialEra?: string;
}) {
  const { state } = useStore();
  const [activeEra, setActiveEra] = useState<VaultEraId>(() => {
    const valid: VaultEraId[] = ['started', 'dm', 'gx', '5ds', 'zexal', 'arcv', 'vrains', 'modern', 'other'];
    return initialEra && valid.includes(initialEra as VaultEraId) ? (initialEra as VaultEraId) : 'started';
  });
  const [query, setQuery] = useState('');
  const [artVersion, setArtVersion] = useState(0);

  useEffect(() => {
    const valid: VaultEraId[] = ['started', 'dm', 'gx', '5ds', 'zexal', 'arcv', 'vrains', 'modern', 'other'];
    if (initialEra && valid.includes(initialEra as VaultEraId)) {
      setActiveEra(initialEra as VaultEraId);
    }
  }, [initialEra]);

  useEffect(() => {
    let dead = false;
    void hydrateCachedCardIds().then(() => { if (!dead) setArtVersion((v) => v + 1); });
    return () => { dead = true; };
  }, []);

  const drawers = useMemo(() => buildEraDrawers(state.data.collections), [state.data.collections]);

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

  if (!state.loaded) return <div className="empty">Unlocking collector case…</div>;
  if (!state.data.collections.length) {
    return (
      <Empty>
        No collections yet. <button className="btn" onClick={onNew}>Create one</button> or <a href="#/data">import your sheet</a>.
      </Empty>
    );
  }

  return (
    <div className="vault-case-frame vault-folder-enter">
      {/* Engraved Brass Era Index Tabs along the top steel lip */}
      <div className="vault-case-tabs" role="tablist" aria-label="Yu-Gi-Oh! Era Drawers">
        {drawers.map((d) => {
          const isActive = !query.trim() && d.era.id === effectiveEra;
          const tabText = d.era.id === 'started' ? 'MY SETS' : d.era.shortLabel.toUpperCase();
          return (
            <button
              key={d.era.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`vault-case-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => { playVaultClick(); setQuery(''); setActiveEra(d.era.id); }}
            >
              <span>{tabText}</span>
            </button>
          );
        })}
      </div>

      {/* Brushed-Steel Case Interior with Brass Corner Rivets */}
      <div className="vault-case-tray">
        <div className="vault-case-rail">
          <div className="vault-case-rail-info">
            <span className="vault-case-era-title">
              {query.trim() ? 'Search Results' : activeDrawer?.era.label}
            </span>
            <span className="vault-case-era-sub mono">
              {query.trim()
                ? `${displayedSets.length} sets`
                : `${activeDrawer?.era.years ?? ''} · ${displayedSets.length} sets`}
            </span>
          </div>
          <div className="vault-case-rail-actions">
            <button type="button" className="vault-brass-mini" disabled={catalogBusy} onClick={onCheckSets}>
              {catalogBusy ? 'Checking…' : 'Sync Sets'}
            </button>
            <button type="button" className="vault-brass-mini" onClick={onNew}>+ New</button>
          </div>
        </div>

        <div className="vault-case-search">
          <input
            type="search"
            className="vault-brass-input"
            placeholder="Filter sets or codes (PSV, LOB, INFO…)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter sets by name or set code"
          />
          {query && (
            <button type="button" className="vault-brass-mini" onClick={() => setQuery('')}>Clear</button>
          )}
        </div>

        {displayedSets.length === 0 ? (
          <div className="empty">No sets match "{query}".</div>
        ) : (
          <div className="velvet-bay-grid">
            {displayedSets.map((col) => (
              <VelvetSetBay key={col.id} col={col} artVersion={artVersion} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
