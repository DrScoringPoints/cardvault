import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../lib/useStore';
import { computeStats } from '../lib/stats';
import { buildEraDrawers, type VaultEraId } from '../lib/vault-eras';
import {
  getDefaultSetSort,
  SORT_PREFS_EVENT,
  sortVaultSets,
  VAULT_SET_SORT_OPTIONS,
  type VaultSetSort,
} from '../lib/sort-prefs';
import { getChibiIconForSet, pickSignatureCard, ygoCroppedImageUrl } from '../lib/vault-icons';
import { getCachedCardId, hydrateCachedCardIds, resolveCardArtId } from '../lib/card-art';
import { go } from '../lib/useHash';
import { playCardFlip, playVaultClick } from '../lib/vault-audio';
import type { Collection } from '../lib/types';
import { Empty } from './ui';
import { loadCardNames, searchCards } from '../lib/ygo';
import { mergeOnlineCards, rankSearchCards, searchCardPath, searchSetCodePath, searchSetCodeQuery, shouldOpenSearchPopup, type SearchCardHit } from '../lib/search-popup';
import { resolveScan } from '../lib/set-code-scan';
import { money } from '../lib/stats';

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
        <span className="velvet-set-name">{col.name}</span>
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
  const [query, setQuery] = useState('');
  // vc51: Search popup (Devin Dec 19 2026). Opens only on Search / Enter, lists unique card names.
  const [popupQuery, setPopupQuery] = useState<string | null>(null);
  const [popupCards, setPopupCards] = useState<SearchCardHit[]>([]);
  const [popupBusy, setPopupBusy] = useState(false);
  const [scanNote, setScanNote] = useState(false);
  // vc52: exact card printing found when the query is a set code such as LOB-001.
  const [popupCode, setPopupCode] = useState<{ code: string; name: string } | null>(null);
  const popupSeq = useRef(0);
  const submitSearch = () => {
    if (!shouldOpenSearchPopup('submit', query)) return;
    const q = query.trim();
    const seq = ++popupSeq.current;
    setPopupQuery(q);
    setPopupBusy(true);
    setPopupCode(null);
    const code = searchSetCodeQuery(q);
    if (code) {
      void (async () => {
        try {
          const hit = await resolveScan([code], state.data.collections);
          if (seq !== popupSeq.current) return;
          if (hit.name) setPopupCode({ code: hit.code || code, name: hit.name });
        } catch { /* offline and unknown locally: fall through to the empty message */ }
        if (seq === popupSeq.current) setPopupBusy(false);
      })();
      return;
    }
    void (async () => {
      const names = (await loadCardNames()) ?? [];
      if (seq !== popupSeq.current) return;
      let hits = rankSearchCards(q, names, state.data.collections);
      setPopupCards(hits);
      if (hits.length < 15 && typeof navigator !== 'undefined' && navigator.onLine !== false) {
        try {
          const online = await searchCards(q, 0, 30);
          if (seq !== popupSeq.current) return;
          hits = mergeOnlineCards(hits, online.cards.map((c) => c.name), q);
          setPopupCards(hits);
        } catch { /* offline: local names are enough */ }
      }
      if (seq === popupSeq.current) setPopupBusy(false);
    })();
  };
  const closePopup = () => { popupSeq.current++; setPopupQuery(null); setPopupCards([]); setPopupCode(null); setPopupBusy(false); };
  useEffect(() => {
    if (popupQuery == null) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePopup(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popupQuery]);
  const launchScan = () => {
    const btn = document.querySelector<HTMLButtonElement>('button.top-scan');
    if (btn) { btn.click(); return; }
    setScanNote(true);
  };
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
    const q = query.trim().toLowerCase();
    if (!q) return activeDrawer?.collections ?? [];
    return sortVaultSets(
      state.data.collections
        .filter((c) => c.kind !== 'binder')
        .filter((c) =>
          c.name.toLowerCase().includes(q) ||
          (c.setCode ?? '').toLowerCase().includes(q) ||
          (c.tcgDate ?? '').includes(q),
        ),
      activeSort,
    );
  }, [query, activeDrawer, state.data.collections, activeSort]);

  const perPage = grid.cols * grid.rows;
  const pageCount = Math.max(1, Math.ceil(displayedSets.length / perPage));
  const safePage = Math.min(page, pageCount - 1);
  const pageSets = displayedSets.slice(safePage * perPage, safePage * perPage + perPage);
  useEffect(() => { setPage(0); }, [effectiveEra, query, perPage, activeSort]);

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
                  const on = !query.trim() && d.era.id === effectiveEra;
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
                        setQuery('');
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
          <form className="vault-search-form" role="search" onSubmit={(e) => { e.preventDefault(); submitSearch(); }}>
            <input
              type="search"
              className="vault-brass-input"
              placeholder="Set, code, or card…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              enterKeyHint="search"
              aria-label="Search sets by name or set code, or cards by name"
            />
            <button type="submit" className="vault-search-btn" aria-label="Search" title="Search cards">
              <span aria-hidden="true">⌕</span>
            </button>
            <button type="button" className="vault-search-scan" onClick={launchScan} aria-label="Scan a card to open its card page with price" title="Scan a card">
              <span aria-hidden="true">▣</span>
            </button>
          </form>
          {query && (
            <button type="button" className="vault-brass-mini" onClick={() => setQuery('')}>Clear</button>
          )}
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
          <div className="empty">{query.trim() ? <>No sets match "{query}".</> : 'No sets in this era'}</div>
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
      {popupQuery != null && createPortal(
        <div className="vault-search-backdrop" role="presentation" onClick={closePopup}>
          <div className="vault-search-popup" role="dialog" aria-modal="true" aria-label={'Card results for ' + popupQuery} onClick={(e) => e.stopPropagation()}>
            <div className="vault-search-popup-head">
              <strong>Cards matching “{popupQuery}”</strong>
              <button type="button" className="vault-search-close" onClick={closePopup} aria-label="Close search results">✕</button>
            </div>
            {popupCode ? (
              <ul className="vault-search-results">
                <li>
                  <button type="button" className="vault-search-result" onClick={() => { const t = popupCode; closePopup(); go(searchSetCodePath(t.name, t.code)); }}>
                    <span className="vault-search-result-name">{popupCode.name}</span>
                    <span className="vault-search-result-meta mono">{popupCode.code}</span>
                  </button>
                </li>
              </ul>
            ) : popupCards.length === 0 ? (
              <p className="muted small">{popupBusy ? 'Searching…' : 'No cards match. Sets matching a code or name are shown on the shelf.'}</p>
            ) : (
              <ul className="vault-search-results">
                {popupCards.map((c) => (
                  <li key={c.name}>
                    <button type="button" className="vault-search-result" onClick={() => { closePopup(); go(searchCardPath(c.name)); }}>
                      <span className="vault-search-result-name">{c.name}</span>
                      <span className="vault-search-result-meta mono">{c.owned ? 'Owned · ' : ''}{c.price != null ? money(c.price) : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted small vault-search-foot">Tap a card to open its card page with prices. Nothing is added to a set.</p>
          </div>
        </div>,
        document.body,
      )}
      {scanNote && createPortal(
        <div className="vault-search-backdrop" role="presentation" onClick={() => setScanNote(false)}>
          <div className="vault-search-popup" role="dialog" aria-modal="true" aria-label="Scan" onClick={(e) => e.stopPropagation()}>
            <div className="vault-search-popup-head">
              <strong>Scan a card</strong>
              <button type="button" className="vault-search-close" onClick={() => setScanNote(false)} aria-label="Close scan note">✕</button>
            </div>
            <p className="muted small">The camera scanner is available in the CardVault Android app. A scan opens the card page with its price and does not add the card to a set.</p>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
