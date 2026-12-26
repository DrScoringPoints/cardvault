import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../lib/useStore';
import { computeStats } from '../lib/stats';
import { buildEraDrawers, type VaultEraId } from '../lib/vault-eras';
import {
  getDefaultSetSort,
  SORT_PREFS_EVENT,

  VAULT_SET_SORT_OPTIONS,
  type VaultSetSort,
} from '../lib/sort-prefs';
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
  const nameRef = useRef<HTMLSpanElement>(null);
  const isCustom = col.kind === 'custom';

  // vc66: shrink a custom binder's name (down to 7px) until it fits in about 3 lines of the full-width tile.
  useLayoutEffect(() => {
    if (!isCustom) return;
    const el = nameRef.current;
    const tile = tileRef.current;
    if (!el || !tile) return;
    const fit = () => {
      let size = 13;
      el.style.fontSize = size + 'px';
      const lh = () => parseFloat(getComputedStyle(el).lineHeight) || size * 1.25;
      const tooBig = () => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > lh() * 3 + 1 || el.scrollHeight > tile.clientHeight - 6;
      while (size > 7 && tooBig()) {
        size -= 0.5;
        el.style.fontSize = size + 'px';
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(tile);
    return () => ro.disconnect();
  }, [isCustom, col.name]);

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
      className={`velvet-bay ps2-tile ${col.kind === 'custom' ? 'is-custom' : ''} ${chibi ? 'has-chibi' : ''} ${stats.owned > 0 ? 'is-started' : ''} ${pct >= 100 && total > 0 ? 'is-complete' : ''}`}
      title={code + " · " + col.name + " (" + stats.owned + "/" + total + ")"}
      aria-label={col.name + " (" + code + "), " + stats.owned + " of " + total + " owned"}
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
        <span ref={nameRef} className="velvet-set-name">{col.name}</span>
        <div className="velvet-set-foot">
          <span className="mono">{stats.owned}/{total}</span>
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
  const [defaultSetSort, setDefaultSetSort] = useState<VaultSetSort>(getDefaultSetSort);
  const [tempSort, setTempSort] = useState<VaultSetSort | null>(null);
  const activeSort: VaultSetSort = tempSort ?? defaultSetSort;
  useEffect(() => {
    const onPref = () => setDefaultSetSort(getDefaultSetSort());
    window.addEventListener(SORT_PREFS_EVENT, onPref);
    window.addEventListener('storage', onPref);
    return () => {
      window.removeEventListener(SORT_PREFS_EVENT, onPref);
      window.removeEventListener('storage', onPref);
    };
  }, []);
  // vc38: hamburger quick menu to pick an era without leaving Collections.
  const [eraMenuOpen, setEraMenuOpen] = useState(false);
  const eraMenuRef = useRef<HTMLDivElement>(null);
  const eraMenuPopRef = useRef<HTMLDivElement>(null);
  const [eraMenuPos, setEraMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  useLayoutEffect(() => {
    if (!eraMenuOpen) return;
    const btn = eraMenuRef.current?.querySelector('button');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    setEraMenuPos({ top: Math.round(r.bottom + 6), left: Math.round(Math.max(8, r.left)) });
  }, [eraMenuOpen]);
  const [artVersion, setArtVersion] = useState(0);
  // 1.1.2: paged vault trays. Sets sit in horizontal rows (3 per row on phones, 4 on wide screens),
  // several rows per page, with brass PAGE arrows instead of a vertical scroll.
  const gridRef = useRef<HTMLDivElement>(null);
  const [grid, setGrid] = useState({ cols: 5, rows: 5 });
  const [page, setPage] = useState(0);
  const swipeX = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const cols = w >= 540 ? 6 : 5;
      // 5 rows fit cleanly on a 412x915 phone screen (5x5 = 25 sets per page, all MY SETS on one screen).
      const rows = h >= 440 ? 5 : h >= 340 ? 4 : 3;
      setGrid((g) => (g.cols === cols && g.rows === rows ? g : { cols, rows }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [state.loaded]);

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

  const drawers = useMemo(() => buildEraDrawers(state.data.collections, activeSort), [state.data.collections, activeSort]);

  // vc38: every era listed in the quick menu and drawer opens that era, even when it has no sets
  // (it then shows its own title and "No sets in this era"). Only an unknown era id falls back.
  const effectiveEra: VaultEraId = useMemo(() => {
    const cur = drawers.find((d) => d.era.id === activeEra);
    return cur ? activeEra : (drawers[0]?.era.id ?? 'started');
  }, [activeEra, drawers]);

  const activeDrawer = drawers.find((d) => d.era.id === effectiveEra) ?? drawers[0];

  const displayedSets = useMemo(() => {
    return activeDrawer?.collections ?? [];
  }, [activeDrawer, state.data.collections, activeSort]);

  const perPage = grid.cols * grid.rows;
  // vc66: a custom binder tile spans a whole row so its name can show in full. Pages are packed by grid
  // cells (a custom binder takes a full row, plus any gap left on the row before it), so a page never
  // spills past the last row. With no custom binders this is the same as slicing perPage items.
  const pages = useMemo(() => {
    const cols = grid.cols;
    const out: Collection[][] = [];
    let cur: Collection[] = [];
    let used = 0;
    let rowUsed = 0;
    for (const c of displayedSets) {
      const custom = c.kind === 'custom';
      let cost = custom ? (rowUsed > 0 ? cols - rowUsed : 0) + cols : 1;
      if (used + cost > perPage && cur.length > 0) {
        out.push(cur);
        cur = [];
        used = 0;
        rowUsed = 0;
        cost = custom ? cols : 1;
      }
      cur.push(c);
      used += cost;
      rowUsed = custom ? 0 : (rowUsed + 1) % cols;
    }
    if (cur.length > 0 || out.length === 0) out.push(cur);
    return out;
  }, [displayedSets, grid.cols, perPage]);
  const pageCount = pages.length;
  const safePage = Math.min(page, pageCount - 1);
  const pageSets = pages[safePage];
  useEffect(() => { setPage(0); }, [effectiveEra, perPage, activeSort]);

  // vc38: close the era quick menu on a tap/click outside it or on Escape.
  useEffect(() => {
    if (!eraMenuOpen) return;
    const onDown = (e: Event) => {
      const t = e.target as Node | null;
      if (t && (eraMenuRef.current?.contains(t) || eraMenuPopRef.current?.contains(t))) return;
      setEraMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setEraMenuOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [eraMenuOpen]);

  if (!state.loaded) return <div className="empty">Unlocking collector case…</div>;
  if (!state.data.collections.length) {
    return (
      <Empty>
        No collections yet. <button className="btn" onClick={onNew}>Create one</button> or <a href="#/data">import your sheet</a>.
      </Empty>
    );
  }

  return (
    <div className="vault-case-frame vault-folder-enter vault-case-paged">
      {/* vc37: the sideways era tab strip is gone; eras are picked with the 9 brass tabs inside the open steel drawer (VaultHub). */}
      {/* Brushed-Steel Case Interior with Brass Corner Rivets */}
      <div className="vault-case-tray">
        <div className="vault-case-rail">
          {/* vc38: three-line quick menu button for eras, at the left of the era title row */}
          <div className="vault-era-menu-wrap" ref={eraMenuRef}>
            <button
              type="button"
              className={`vault-era-menu-btn ${eraMenuOpen ? 'is-open' : ''}`}
              aria-label="Choose era"
              aria-haspopup="menu"
              aria-expanded={eraMenuOpen}
              onClick={() => { playVaultClick(); setEraMenuOpen((o) => !o); }}
            >
              <span /><span /><span />
            </button>
            {/* portalled to <body>: the paged steel tray clips overflow, so an in-tray dropdown would be cut off */}
            {eraMenuOpen && createPortal(
              <div className="vault-era-menu" role="menu" aria-label="Eras" ref={eraMenuPopRef} style={eraMenuPos} onPointerDown={(e) => e.stopPropagation()}>
                <div className="vault-era-menu-head mono">ERAS</div>
                {drawers.map((d) => {
                  const on = d.era.id === effectiveEra;
                  const label = d.era.id === 'started' ? 'MY SETS' : d.era.shortLabel.toUpperCase();
                  return (
                    <button
                      key={d.era.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={on}
                      className={`vault-era-menu-item ${on ? 'is-active' : ''}`}
                      onClick={() => {
                        playVaultClick();
                        setActiveEra(d.era.id);
                        setPage(0);
                        setEraMenuOpen(false);
                      }}
                    >
                      <span className="vault-era-menu-dot" style={{ background: d.era.accent }} />
                      <span className="vault-era-menu-label">{label}</span>
                      <span className="vault-era-menu-count mono">{d.collections.length}</span>
                      {on && <span className="vault-era-menu-check" aria-hidden="true">✓</span>}
                    </button>
                  );
                })}
              </div>,
              document.body,
            )}
          </div>
          <div className="vault-case-rail-info">
            <span className="vault-case-era-title">
              {activeDrawer?.era.label}
            </span>
            <span className="vault-case-era-sub mono">
              S2
            </span>
          </div>
          <div className="vault-case-rail-actions">
            <button type="button" className="vault-brass-mini" disabled={catalogBusy} onClick={onCheckSets}>
              {catalogBusy ? 'Checking…' : 'Sync Sets'}
            </button>
            <button type="button" className="vault-brass-mini vault-new-binder-btn" onClick={onNew}>＋ New Binder</button>
          </div>
        </div>

        <div className="vault-case-search vault-case-sort-only">
          <select
            className={'vault-sort-select' + (tempSort ? ' is-temp' : '')}
            value={activeSort}
            onChange={(e) => {
              const next = e.target.value as VaultSetSort;
              setTempSort(next === defaultSetSort ? null : next);
            }}
            aria-label="Sort sets (temporary)"
            data-temp-sort={tempSort ? 'true' : 'false'}
            title={tempSort ? 'Temporary sort for this visit — change default in Settings' : 'Sort sets for this visit (change default in Settings)'}
          >
            {VAULT_SET_SORT_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>{tempSort === o.id ? '★ ' + o.shortLabel : o.shortLabel}</option>
            ))}
          </select>
        </div>

        {displayedSets.length === 0 ? (
          <div className="empty">No sets in this era</div>
        ) : (
          <div
            className="velvet-bay-grid velvet-bay-paged"
            ref={gridRef}
            style={{ gridTemplateColumns: 'repeat(' + grid.cols + ', minmax(0, 1fr))', gridTemplateRows: 'repeat(' + grid.rows + ', minmax(0, 1fr))' }}
            onTouchStart={(e) => { swipeX.current = e.touches.length === 1 ? e.touches[0].clientX : null; }}
            onTouchEnd={(e) => {
              const x0 = swipeX.current; swipeX.current = null;
              if (x0 == null || e.changedTouches.length !== 1) return;
              const dx = e.changedTouches[0].clientX - x0;
              if (Math.abs(dx) < 50) return;
              if (dx < 0) setPage(Math.min(pageCount - 1, safePage + 1)); else setPage(Math.max(0, safePage - 1));
            }}
          >
            {pageSets.map((col) => (
              <VelvetSetBay key={col.id} col={col} artVersion={artVersion} />
            ))}
          </div>
        )}

        <div className="vault-case-pager" aria-label="Set pages">
          <button type="button" className="vault-brass-arrow-btn vault-case-page-btn" disabled={safePage <= 0}
            aria-label="Previous page of sets" onClick={() => { playVaultClick(); setPage(Math.max(0, safePage - 1)); }}>←</button>
          <span className="vault-case-page-label mono">PAGE {safePage + 1} / {pageCount}</span>
          <button type="button" className="vault-brass-arrow-btn vault-case-page-btn" disabled={safePage >= pageCount - 1}
            aria-label="Next page of sets" onClick={() => { playVaultClick(); setPage(Math.min(pageCount - 1, safePage + 1)); }}>→</button>
        </div>
      </div>
    </div>
  );
}
