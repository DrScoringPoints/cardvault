import { rowKey } from '../lib/row-identity';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/useStore';
import { computeStats, freshBasis, isUpcomingDate, money, rarityBreakdown, setListNeedsReload } from '../lib/stats';
import { completionCost, formatCostToComplete, lowOnly, numberFor, rarityFor, usesNamePrintings, usesSetRarityChoice, ygoPrintingId, type CompletionCost } from '../lib/printings';
import { trackPrices } from '../lib/price-status';
import { hydrateCollectionPrintings, needsPrintingHydration } from '../lib/hydrate-printings';
import { familyForCollection } from '../lib/reprint-editions';
import { AZ_DEFAULT_STATUS, azEffectiveStatus, isPriceSort, itemsOf, useFilters, useFiltered, type Item, type Sort } from '../lib/filter';
import { BINDER_SORT_OPTIONS, getDefaultBinderSort, SORT_PREFS_EVENT, type BinderCardSort } from '../lib/sort-prefs';
import { BinderPicker } from './BinderPicker';
import { isPersonalBinder } from '../lib/binders';
import { BinderView } from './BinderView';
import { TrunkGrid } from './TrunkGrid';
import { cardPagePath } from '../lib/card-page-path';
import { SPECIAL_BINDER_ID } from '../lib/binder-dedupe';
import { assignStableSlots, moveBinderSlot } from '../lib/binder-slots';
import { PrintingPicker } from './PrintingPicker';
import { CardTable, Empty, Progress, Rarity, Ring, Stat } from './ui';
import { FilterBar } from './Filters';
import { attachSetCards, cardsFromSetInfo } from '../lib/catalog';
import { getCardsInSet } from '../lib/ygo';
import { searchPrintings, type PrintingHit } from '../lib/printing-search';
import { matchSets, setPath } from '../lib/set-search';
import { go } from '../lib/useHash';
import { neighborCollections, readDashboardFilter } from '../lib/dashboard-order';
import { defaultOwnedEdition, formatPrintingPrices, isLimitedEditionPrinting, isLimitedEditionProduct } from '../lib/limited-edition';
import { useStayInAddBox } from '../lib/stay-in-add-box';

// vc60: keep a trailing parenthetical like "(A-Z)" together so the header never breaks as "(A-" / "Z)".
function keepParenthetical(name: string) {
  const m = /^(.*\S)(\s+)(\([^()]*\))\s*$/.exec(name);
  if (!m) return name;
  return <>{m[1]}{m[2]}<span className="title-keep">{m[3]}</span></>;
}

const azCountLabel = (n: number, status: string) => n.toLocaleString() + (status === 'owned' ? ' owned' : status === 'needed' ? ' needed' : '') + ' cards';

export function CollectionView({ id, onOpen: _onOpen, initialQ = '', initialLetter = '', focusKey = '' }: { id: string; onOpen: (it: Item) => void; initialQ?: string; initialLetter?: string; focusKey?: string }) {
  const { state, dispatch } = useStore();
  const col = state.data.collections.find((c) => c.id === id);
  const [defaultBinderSort, setDefaultBinderSort] = useState<BinderCardSort>(getDefaultBinderSort);
  const [f, set] = useFilters({ groupBy: 'none', q: initialQ, sort: getDefaultBinderSort(), ...(id === SPECIAL_BINDER_ID ? { status: AZ_DEFAULT_STATUS } : {}) });
  const isTempSort = f.sort !== defaultBinderSort;
  useEffect(() => {
    const onPref = () => setDefaultBinderSort(getDefaultBinderSort());
    window.addEventListener(SORT_PREFS_EVENT, onPref);
    window.addEventListener('storage', onPref);
    return () => {
      window.removeEventListener(SORT_PREFS_EVENT, onPref);
      window.removeEventListener('storage', onPref);
    };
  }, []);
  useEffect(() => {
    set({ sort: defaultBinderSort });
  }, [id, defaultBinderSort]);
  const [more, setMore] = useState(false);
  const [allRar, setAllRar] = useState(false);
  const [viewMode, setViewMode] = useState<'trunk' | 'list' | 'binder'>(() => {
    if (focusKey) return 'trunk';
    try {
      const v = localStorage.getItem('cardvault-view');
      if (v === 'list' || v === 'binder' || v === 'trunk') return v;
    } catch { /* ignore */ }
    return 'trunk';
  });
  const [azLetter, setAzLetter] = useState<string>(() => (initialLetter ? initialLetter.toUpperCase() : ''));
  const [loadErr, setLoadErr] = useState('');
  const [loadingSet, setLoadingSet] = useState(false);
  const [rename, setRename] = useState('');
  const [adding, setAdding] = useState('');
  const [hits, setHits] = useState<PrintingHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [addMsg, setAddMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [picking, setPicking] = useState<Item | null>(null);
  const [setInfoOpen, setSetInfoOpen] = useState(false);
  const [trunkOwnedOnly, setTrunkOwnedOnly] = useState<'all' | 'owned' | 'missing'>('all');
  const addBox = useStayInAddBox();
  const items = useMemo(() => (col ? itemsOf([col]) : []), [col]);
  const isAzBinder = Boolean(col && (col.id === SPECIAL_BINDER_ID || /special binder|a.?z/i.test(col.name)));
  // vc57 (Devin: A to Z defaults to owned cards; searching shows owned or needed even while Owned is selected).
  const azSearching = isAzBinder && f.q.trim().length > 0;
  const azCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!isAzBinder) return map;
    for (let i = 0; i < items.length; i++) {
      const ch = (items[i].card.name.trim()[0] ?? '#').toUpperCase();
      const key = /[A-Z]/.test(ch) ? ch : '#';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [isAzBinder, items]);
  // While searching A to Z, ignore the Owned / Needed / All choice so every match shows with its status.
  const filteredRaw = useFiltered(items, azSearching ? { ...f, status: azEffectiveStatus(f.status, f.q) } : f);
  const shown = useMemo(() => {
    if (!isAzBinder || !azLetter) return filteredRaw;
    return filteredRaw.filter((it) => {
      const ch = (it.card.name.trim()[0] ?? '#').toUpperCase();
      return azLetter === '#' ? !/[A-Z]/.test(ch) : ch === azLetter;
    });
  }, [isAzBinder, azLetter, filteredRaw]);
  useEffect(() => {
    if (!col || viewMode !== 'binder') return;
    const next = assignStableSlots(col.cards, col.pages, new Date().toISOString());
    if (next !== col.cards) dispatch({ type: 'setCards', collectionId: col.id, cards: next });
  }, [viewMode, col, dispatch]);
  const setCodeHits = adding.trim().length >= 3 ? matchSets(adding, state.data.collections) : [];
  // High end only on real set tiles; A-Z / binders show the low end (the priciest of everything is not useful there).
  const tileCost = (cc: CompletionCost) => (col && usesNamePrintings(col) ? lowOnly(cc) : cc);
  const viewCost = tileCost(completionCost(shown.map((x) => x.card)));
  const viewNeed = viewCost.low > 0 || viewCost.missing
    ? formatCostToComplete(viewCost, 'still needed in this view')
    : { text: '', note: undefined as string | undefined };
  const stats = useMemo(() => computeStats(col?.cards ?? []), [col]);
  const rar = useMemo(() => rarityBreakdown(col?.cards ?? []), [col]);
  useEffect(() => { if (col) dispatch({ type: 'touchRecent', id: col.id }); }, [col?.id, dispatch]);
  useEffect(() => {
    if (!col?.isNew) return;
    dispatch({ type: 'patchCollection', id: col.id, patch: { isNew: undefined } });
  }, [col?.id, col?.isNew, dispatch]);

  useEffect(() => {
    if (!col || !setListNeedsReload(col)) return;
    let dead = false;
    const target = col;
    setLoadingSet(true); setLoadErr('');
    getCardsInSet(target.name)
      .then((infos) => {
        if (dead) return;
        const incoming = cardsFromSetInfo(infos, target.name, target.setCode ?? '', target.id);
        const next = attachSetCards(target, incoming);
        dispatch({ type: 'setCards', collectionId: target.id, cards: next.cards });
      })
      .catch((e: Error) => { if (!dead) setLoadErr(e.message); })
      .finally(() => { if (!dead) setLoadingSet(false); });
    return () => { dead = true; };
  }, [col?.id, col?.cardsLoaded, col?.officialCount, col?.cards.length, dispatch]);

  useEffect(() => {
    if (!col || !col.cards.length || !needsPrintingHydration(col)) return;
    let dead = false;
    const target = col;
    setLoadingSet(true);
    trackPrices(hydrateCollectionPrintings(target))
      .then((cards) => {
        if (dead || !cards) return;
        dispatch({ type: 'setCards', collectionId: target.id, cards });
      })
      .catch((e: Error) => { if (!dead) setLoadErr(e.message); })
      .finally(() => { if (!dead) setLoadingSet(false); });
    return () => { dead = true; };
  }, [col?.id, col?.cards.length, col?.cardsLoaded, dispatch]);

  useEffect(() => {
    if (!col || !usesNamePrintings(col)) return;
    const q = adding.trim();
    if (q.length < 2) { setHits([]); setSearching(false); return; }
    let dead = false;
    setSearching(true);
    const t = setTimeout(() => {
      searchPrintings(q, state.data.collections, { allowNetwork: true, limit: 12 })
        .then((r) => { if (!dead) setHits(r); })
        .catch(() => { if (!dead) setHits([]); })
        .finally(() => { if (!dead) setSearching(false); });
    }, 300);
    return () => { dead = true; clearTimeout(t); };
  }, [adding, col?.id, state.data.collections]);


  const swipeFrom = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!col) return;
    const ignore = (el: EventTarget | null) => {
      const n = el instanceof Element ? el : null;
      return !!n?.closest('input, textarea, select, button, a, .table, .quick-add, .filters, .print-select');
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const n = neighborCollections(state.data.collections, state.data.trunks, col.id, readDashboardFilter());
      if (e.key === 'ArrowLeft' && n.prev) { e.preventDefault(); go(`/c/${n.prev.id}`); }
      if (e.key === 'ArrowRight' && n.next) { e.preventDefault(); go(`/c/${n.next.id}`); }
    };
    const onStart = (e: TouchEvent) => {
      if (ignore(e.target) || e.changedTouches.length !== 1) { swipeFrom.current = null; return; }
      swipeFrom.current = { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    };
    const onEnd = (e: TouchEvent) => {
      const start = swipeFrom.current;
      swipeFrom.current = null;
      if (!start || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const n = neighborCollections(state.data.collections, state.data.trunks, col.id, readDashboardFilter());
      if (dx < 0 && n.next) go(`/c/${n.next.id}`);
      if (dx > 0 && n.prev) go(`/c/${n.prev.id}`);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchend', onEnd);
    };
  }, [col?.id, state.data.collections, state.data.trunks]);

  useEffect(() => {
    if (!setInfoOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSetInfoOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setInfoOpen]);

  if (!col) return <Empty>Collection not found. <a href="#/">Back to dashboard</a></Empty>;
  const rep = col.reported;
  const badge = (() => {
    if (!rep || rep.total == null) return undefined;
    if (rep.total !== stats.total) return <span className="warn">sheet listed {rep.total} cards</span>;
    const ownedDiff = rep.owned != null && rep.owned !== stats.owned;
    const costDiff = rep.cost != null && Math.abs(rep.cost - stats.cost) >= 0.02;
    if (ownedDiff || costDiff) return <span className="muted">edited since import</span>;
    return <span className="ok">✓ matches your sheet</span>;
  })();

  const addHit = (hit: PrintingHit, requested: '1st' | 'unl' = 'unl') => {
    addBox.stay({ focus: true });
    const edition = defaultOwnedEdition({ setName: hit.setName, setCode: hit.setCode, number: hit.setCode, price1st: hit.price1st, priceLe: hit.priceLe }, requested);
    const printing = { id: hit.id || ygoPrintingId(hit.setCode, hit.rarity), label: hit.setName, number: hit.setCode, rarity: hit.rarity, price: hit.price, price1st: hit.price1st ?? null, priceLe: hit.priceLe ?? null };
    const existing = col.cards.find((c) => c.name.toLowerCase() === hit.name.toLowerCase());
    const ts = new Date().toISOString();
    const editionNote = edition === '1st' ? ' as 1st Edition' : edition === 'le' ? ' as Limited Edition' : '';
    if (existing) {
      const printings = existing.printings?.some((p) => p.id === printing.id)
        ? existing.printings
        : [...(existing.printings ?? []), printing];
      dispatch({
        type: 'setCards',
        collectionId: col.id,
        cards: col.cards.map((c) => {
          if (c.id !== existing.id) return c;
          const next = { ...c, owned: true, ownedPrinting: printing.id, ownedEdition: edition, ownedUpdatedAt: ts, addedAt: c.addedAt ?? ts, number: hit.setCode || c.number, rarity: hit.rarity || c.rarity, set: hit.setName || c.set, price: hit.price, printings };
          return { ...next, basis: c.basis ?? freshBasis(next, col) };
        }),
      });
      setAddMsg({ ok: true, text: `Marked ${hit.name} (${hit.setCode} ${hit.rarity})${editionNote} as owned.` });
    } else {
      dispatch({
        type: 'addCard',
        collectionId: col.id,
        card: {
          id: `${col.id}:${Date.now()}`,
          number: hit.setCode,
          name: hit.name,
          rarity: hit.rarity,
          price: hit.price,
          owned: true,
          ownedPrinting: printing.id,
          ownedEdition: edition,
          ownedUpdatedAt: ts,
          set: hit.setName,
          printings: [printing],
        },
      });
      setAddMsg({ ok: true, text: `Added ${hit.name} (${hit.setCode} ${hit.rarity})${editionNote} as owned.` });
    }
    addBox.stay({ focus: true });
  };

  const removeSelf = () => {
    if (!confirm(`Delete “${col.name}” and its ${col.cards.length} cards from this device? This can also sync as a deletion.`)) return;
    dispatch({ type: 'removeCollection', id: col.id });
    go('/');
  };

  const nav = neighborCollections(state.data.collections, state.data.trunks, col.id, readDashboardFilter());
  // vc55 (Devin: "anytime I click on a card to link to the card page"): every card tap opens its Card Page on that printing.
  const openCardPage = (it: Item) => go(cardPagePath(it.card.name, numberFor(it.card, it.col), rarityFor(it.card, it.col)));
  const goPrev = () => { if (nav.prev) go(`/c/${nav.prev.id}`); };
  const goNext = () => { if (nav.next) go(`/c/${nav.next.id}`); };

  // 1.1.2: every real set opens straight into the compact Tag Force trunk grid.
  // Binders and custom collections keep their own pages.
  const isTrunkSet = col != null && col.kind !== 'binder' && col.kind !== 'custom';
  const trunkShown = isTrunkSet
    ? shown.filter((it) => (trunkOwnedOnly === 'owned' ? it.card.owned : trunkOwnedOnly === 'missing' ? !it.card.owned : true))
    : shown;
  if (col && isTrunkSet) {
    const total = stats.total || col.officialCount || 0;
    return (
      <div className="tf-trunk" data-set-nav-swipe>
        <div className="tf-trunk-bar">
          <a className="tf-trunk-back" href="#/collections">← Collections</a>
          <div className="tf-trunk-title">
            <strong className="tf-trunk-name">{col.name}</strong>
            <span className="tf-trunk-code mono">{col.setCode ? col.setCode + ' · ' : ''}{col.name}</span>
          </div>
          <span className="tf-trunk-owned mono" title="Owned / total">{stats.owned}/{total}</span>
        </div>
        <div className="tf-trunk-tools">
          <button type="button" className="tf-trunk-arrow" disabled={!nav.prev} onClick={goPrev}
            aria-label={nav.prev ? 'Previous set: ' + nav.prev.name : 'No previous set'} title={nav.prev?.name}>← Prev</button>
          <input
            type="search"
            className="tf-trunk-search"
            placeholder="Find a card…"
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            aria-label="Find a card in this set"
          />
          <button type="button" className={'tf-trunk-chip ' + (trunkOwnedOnly !== 'all' ? 'on' : '')}
            onClick={() => setTrunkOwnedOnly((v) => (v === 'all' ? 'missing' : v === 'missing' ? 'owned' : 'all'))}
            aria-label="Cycle owned filter">
            {trunkOwnedOnly === 'all' ? 'All' : trunkOwnedOnly === 'missing' ? 'Missing' : 'Owned'}
          </button>
          <select
            className={'tf-trunk-sort' + (isTempSort ? ' is-temp' : '')}
            value={f.sort}
            onChange={(e) => set({ sort: e.target.value as Sort })}
            aria-label="Sort cards (temporary)"
            data-temp-sort={isTempSort ? 'true' : 'false'}
            title={isTempSort ? 'Temporary sort for this visit — change default in Settings' : 'Sort cards for this visit (change default in Settings)'}
          >
            {BINDER_SORT_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>{isTempSort && f.sort === o.id ? '★ ' + o.shortLabel : o.shortLabel}</option>
            ))}
          </select>
          <button type="button" className="tf-trunk-chip tf-trunk-info" onClick={() => setSetInfoOpen(true)}>Info</button>
          <button type="button" className="tf-trunk-arrow" disabled={!nav.next} onClick={goNext}
            aria-label={nav.next ? 'Next set: ' + nav.next.name : 'No next set'} title={nav.next?.name}>Next →</button>
        </div>
        {loadingSet && <p className="muted small tf-trunk-note">{col.cards.length && needsPrintingHydration(col) && !setListNeedsReload(col) ? 'Loading printing prices…' : 'Loading the card list for this set…'}</p>}
        {loadErr && <div className="notice bad">{loadErr}</div>}
        <TrunkGrid
          col={col}
          items={trunkShown}
          focusKey={focusKey}
          priceSort={isPriceSort(f.sort)}
          onSelect={openCardPage}
        />
        {setInfoOpen && (
          <div className="tf-info-backdrop" onClick={() => setSetInfoOpen(false)} role="presentation">
            <div className="tf-info-modal" role="dialog" aria-modal="true" aria-label={'Set info for ' + col.name} onClick={(e) => e.stopPropagation()}>
              <div className="tf-info-head">
                <strong>{col.setCode ? col.setCode + ' · ' : ''}{col.name}</strong>
                <button type="button" className="tf-trunk-chip" onClick={() => setSetInfoOpen(false)} aria-label="Close set info">✕</button>
              </div>
              <div className="tf-info-stats">
                <span><small>Owned</small><b className="mono">{stats.owned} / {total}</b></span>
                <span><small>Value owned</small><b className="mono">{money(stats.ownedValue)}</b></span>
                <span><small>To complete</small><b className="mono">{formatCostToComplete(tileCost({ low: stats.cost, high: stats.costHigh, ranged: stats.costRanged, missing: stats.costMissing, includesFirstEdition: stats.costIncludesFirstEdition })).text}</b></span>
              </div>
              {col.tcgDate && <p className="muted small">{isUpcomingDate(col.tcgDate) ? 'Upcoming ' : 'Released '}{col.tcgDate}{col.pages ? ' · Pages ' + col.pages : ''}</p>}
              <BinderPicker col={col} />
              <div className="rarity-bars tf-info-rarities">
                {rar.map((r) => (
                  <div key={r.rarity} className="rbar">
                    <Rarity r={r.rarity} />
                    <Progress pct={(r.owned / r.total) * 100} label={r.rarity + ' completion'} />
                    <span className="muted small mono">{r.owned}/{r.total}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <nav className={'set-nav' + (isAzBinder ? ' set-nav-az' : '')} aria-label="Nearby collections">
        <a className="back" href={col.kind === 'binder' ? '#/binders' : '#/collections'}>← {col.kind === 'binder' ? 'Binders' : 'Collections'}</a>
        {!isAzBinder && (<>
        <div className="set-nav-arrows">
          <button
            type="button"
            className="set-nav-btn"
            disabled={!nav.prev}
            title={nav.prev ? `Previous: ${nav.prev.name}` : 'No previous collection'}
            aria-label={nav.prev ? `Previous collection: ${nav.prev.name}` : 'No previous collection'}
            onClick={goPrev}
          >
            <span aria-hidden="true">←</span>
            <span className="set-nav-name">{keepParenthetical(nav.prev?.name ?? '')}</span>
          </button>
          <button
            type="button"
            className="set-nav-btn next"
            disabled={!nav.next}
            title={nav.next ? `Next: ${nav.next.name}` : 'No next collection'}
            aria-label={nav.next ? `Next collection: ${nav.next.name}` : 'No next collection'}
            onClick={goNext}
          >
            <span className="set-nav-name">{keepParenthetical(nav.next?.name ?? '')}</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
        <span className="muted small set-nav-hint">Swipe left or right on this bar or the summary to change sets (swipes over the card list scroll instead) · ← → keys on a keyboard</span>
        </>)}
      </nav>
      <section className={`summary ${isPersonalBinder(col) ? 'summary-golden-safe' : isAzBinder ? 'summary-az-shelf' : 'summary-vault'}`} data-set-nav-swipe>
        {!isPersonalBinder(col) && <Ring pct={stats.pct} />}
        <div className="grow">
          <h1 className="title">{keepParenthetical(col.name)}</h1>
          <div className="muted small">
            {col.kind === 'binder' ? 'Binder' : col.kind === 'custom' ? 'Custom collection' : 'Set'}
            {col.series === 'main' ? ' · Main Booster' : col.series === 'side' ? ' · Side Booster' : ''}
            {col.setCode ? ` · ${col.setCode}` : ''}
            {col.tcgDate ? (isUpcomingDate(col.tcgDate) ? ` · Upcoming ${col.tcgDate}` : ` · ${col.tcgDate}`) : ''}
          </div>
          {col.kind === 'set' && <BinderPicker col={col} />}
          {!isPersonalBinder(col) && <Progress pct={stats.pct} label="Completion" />}
        </div>
        <div className="stats">
          <Stat label={isPersonalBinder(col) ? 'Cards' : 'Owned'} value={isPersonalBinder(col) ? String(stats.total) : `${stats.owned} / ${stats.total || col.officialCount || 0}`} />
          <Stat label={isPersonalBinder(col) ? 'Total value' : 'Value owned'} value={money(stats.ownedValue)} sub={isPersonalBinder(col) ? (loadingSet ? 'Updating prices…' : undefined) : <>{loadingSet ? 'Updating prices… · ' : ''}of {money(stats.value)}</>} />
          {!isPersonalBinder(col) && (
            <Stat label="To complete" value={formatCostToComplete(tileCost({ low: stats.cost, high: stats.costHigh, ranged: stats.costRanged, missing: stats.costMissing, includesFirstEdition: stats.costIncludesFirstEdition })).text} sub={<>{loadingSet ? <div className="muted small">Updating prices…</div> : null}{formatCostToComplete(tileCost({ low: stats.cost, high: stats.costHigh, ranged: stats.costRanged, missing: stats.costMissing, includesFirstEdition: stats.costIncludesFirstEdition })).note ?? badge}{stats.ownedFirstFallback ? <div className="muted small">{stats.ownedFirstFallback === 1 ? '1 owned 1st Ed card has no 1st Edition price; Unlimited used' : `${stats.ownedFirstFallback} owned 1st Ed cards have no 1st Edition price; Unlimited used`}</div> : null}</>} />
          )}
        </div>
      </section>

      {!usesNamePrintings(col) && isLimitedEditionProduct(col.name, col.setCode) && (
        <p className="muted small">Cards in this set are Limited Edition — there is no 1st Edition to mark.</p>
      )}
      {!usesNamePrintings(col) && stats.owned > 0 && !isLimitedEditionProduct(col.name, col.setCode) && (
        <div className="bulk-edition muted small">
          Edition for every owned card in this set:
          <button className="btn small" onClick={() => { if (confirm(`Mark all ${stats.owned} owned cards in ${col.name} as 1st Edition? Cards with no 1st Edition price keep using the Unlimited price.`)) dispatch({ type: 'setEditionAll', collectionId: col.id, edition: '1st' }); }}>Mark all 1st Ed</button>
          <button className="btn small" onClick={() => { if (confirm(`Mark all ${stats.owned} owned cards in ${col.name} as Unlimited?`)) dispatch({ type: 'setEditionAll', collectionId: col.id, edition: 'unl' }); }}>Mark all Unlimited</button>
        </div>
      )}

      {loadingSet && <p className="muted">{col.cards.length && needsPrintingHydration(col) && !setListNeedsReload(col) ? 'Loading printing prices…' : 'Loading the card list for this set…'}</p>}
      {loadErr && <div className="notice bad">{loadErr}</div>}

      {usesNamePrintings(col) && !isAzBinder && (
        <section className="panel quick-add">
          <h2>Add a card</h2>
          <p className="muted small">Search any card by name or set code, pick the printing, and add it here. New cards are marked owned with today’s date and the current market price as the cost basis.</p>
          <input
            ref={addBox.ref}
            className="input grow quick-add-input"
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="e.g. jinzo psv secret or blue eyes lob ultra"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) { e.preventDefault(); addHit(hits[0]); } }}
            aria-label="Search by card name, set, or rarity"
          />
          {searching && <p className="muted small">Searching…</p>}
          {addMsg && <div className={`notice ${addMsg.ok ? 'ok' : 'bad'}`} role="status">{addMsg.text}</div>}
          {adding.trim().length >= 2 && !searching && hits.length === 0 && setCodeHits.length === 0 && (
            <p className="muted small">No printings matched “{adding.trim()}”.</p>
          )}
          {setCodeHits.length > 0 && (
            <div className="table" style={{ marginTop: 8 }} role="listbox" aria-label="Matching sets">
              {setCodeHits.map((h) => (
                <button type="button" className="row row-as-btn" key={h.id} onClick={() => go(setPath(h))}>
                  <div className="row-main">
                    <span className="row-name">{h.name}</span>
                    <span className="row-sub"><span className="mono">{h.setCode}</span>{h.via === 'contained' ? ' · folded into this collection' : ' · open set'}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
          {hits.length > 0 && (
            <div className="table" style={{ marginTop: 8 }} role="listbox" aria-label="Matching printings">
              {hits.map((h) => (
                <div className="row quick-add-row" key={`${h.name}|${h.id}`} role="option">
                  <button type="button" className="row-main" onClick={() => addHit(h)}>
                    <span className="row-name">{h.name}</span>
                    <span className="row-sub">
                      <span>{h.setName}</span>
                      <span className="mono">{h.setCode}</span>
                    </span>
                  </button>
                  <Rarity r={h.rarity} />
                  <span className="price mono">{formatPrintingPrices(h, money)}</span>
                  <span className="printing-mark">
                    <button type="button" className="btn ghost small" onClick={() => addHit(h)}>Add</button>
                    {isLimitedEditionPrinting({ setName: h.setName, setCode: h.setCode, number: h.setCode, price1st: h.price1st, priceLe: h.priceLe }) ? (
                      <span className="chip-print on" title="Limited Edition">Limited Edition</span>
                    ) : (
                      <button type="button" className="chip-print" title="Add as 1st Edition" onClick={() => addHit(h, '1st')}>1st Ed</button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {col.kind === 'custom' && (
        <section className="panel">
          <h2>Collection</h2>
          <div className="hero-actions" style={{ justifyContent: 'flex-start', marginTop: 4 }}>
            <input className="input" value={rename || col.name} onChange={(e) => setRename(e.target.value)} aria-label="Rename collection" />
            <button className="btn" disabled={!rename.trim() || rename.trim() === col.name} onClick={() => { dispatch({ type: 'patchCollection', id: col.id, patch: { name: rename.trim() } }); setRename(''); }}>Rename</button>
            <button className="btn danger" onClick={removeSelf}>Delete collection</button>
          </div>
        </section>
      )}

      {!isAzBinder && <section className="rarity-bars">
        {rar.slice(0, allRar ? rar.length : 6).map((r) => (
          <div key={r.rarity} className="rbar">
            <Rarity r={r.rarity} />
            <Progress pct={(r.owned / r.total) * 100} label={`${r.rarity} completion`} />
            <span className="muted small mono">{r.owned}/{r.total}</span>
          </div>
        ))}
        {rar.length > 6 && <button className="btn ghost small" onClick={() => setAllRar(!allRar)}>{allRar ? 'Fewer rarities' : `+${rar.length - 6} more rarities`}</button>}
      </section>}

      {col.description && !isAzBinder && (
        <p className="muted small desc" onClick={() => setMore(!more)} style={{ cursor: 'pointer' }}>
          {more || col.description.length < 220 ? col.description : `${col.description.slice(0, 200)}… (tap to expand)`}
        </p>
      )}

      {isAzBinder ? (
        <div className="az-clean-tools" aria-label="A to Z search and status">
          <input
            className="input az-clean-search"
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Search A to Z by name or set code…"
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            aria-label="Search the A to Z binder"
          />
          <div className="seg az-clean-status" role="group" aria-label="Show">
            {(['owned', 'needed', 'all'] as const).map((st) => (
              <button key={st} type="button" className={!azSearching && f.status === st ? 'on' : ''} aria-pressed={!azSearching && f.status === st} onClick={() => set({ status: st, ...(azSearching ? { q: '' } : {}) })}>
                {st === 'owned' ? 'Owned' : st === 'needed' ? 'Needed' : 'All'}
              </button>
            ))}
          </div>
        </div>
      ) : <FilterBar f={f} set={set} rarities={rar.map((r) => r.rarity)} groupOptions tempSort={isTempSort} />}
      {azSearching && (
        <div className="az-search-status" role="status" aria-label="A to Z search results">
          {shown.length === 0 ? (
            <span>No card in A to Z matches “{f.q.trim()}”.</span>
          ) : (
            <span>
              <b className="mono">{shown.length}</b> match{shown.length === 1 ? '' : 'es'} in A to Z · <b className="ok">{shown.filter((it) => it.card.owned).length} owned</b> · <b className="az-needed-count">{shown.filter((it) => !it.card.owned).length} needed</b>
            </span>
          )}
        </div>
      )}
      {!(isAzBinder && azSearching) && <div className="muted small count">{isAzBinder ? azCountLabel(shown.length, f.status) : (shown.length.toLocaleString() + ' cards')}{viewNeed.text ? ` · ${viewNeed.text}` : ''}{viewNeed.note ? ` · ${viewNeed.note}` : ''}</div>}
      {usesNamePrintings(col) && !isAzBinder && <p className="muted small">Owned cards show the printing you have (set code, rarity, and 1st Ed or Limited Edition if marked). Tap that line to switch printings. Open a card to compare prices, cheapest first.</p>}
      {isAzBinder && (
        <div className="az-bookshelf-bar" role="tablist" aria-label="A-Z Bookshelf volumes">
          <button type="button" role="tab" aria-selected={!azLetter} className={`az-book-spine ${!azLetter ? 'on' : ''}`} onClick={() => setAzLetter('')}>
            <span>All</span>
            <small className="mono">{items.length}</small>
          </button>
          {['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')].map((L) => {
            const cnt = azCounts.get(L) ?? 0;
            if (L === '#' && cnt === 0) return null;
            return (
              <button
                key={L}
                type="button"
                role="tab"
                aria-selected={azLetter === L}
                className={`az-book-spine ${azLetter === L ? 'on' : ''} ${cnt === 0 ? 'empty' : ''}`}
                disabled={cnt === 0}
                onClick={() => setAzLetter(L)}
              >
                <span>{L}</span>
                <small className="mono">{cnt}</small>
              </button>
            );
          })}
        </div>
      )}
      {!isAzBinder && <div className="seg" role="group" aria-label="View" style={{ margin: '6px 0' }}>
        <button className={viewMode === 'trunk' ? 'on' : ''} onClick={() => { setViewMode('trunk'); try { localStorage.setItem('cardvault-view', 'trunk'); } catch { /* ignore */ } }}>Trunk grid</button>
        <button className={viewMode === 'list' ? 'on' : ''} onClick={() => { setViewMode('list'); try { localStorage.setItem('cardvault-view', 'list'); } catch { /* ignore */ } }}>List</button>
        <button className={viewMode === 'binder' ? 'on' : ''} onClick={() => { setViewMode('binder'); try { localStorage.setItem('cardvault-view', 'binder'); } catch { /* ignore */ } }}>Binder pages</button>
      </div>}
      {viewMode === 'trunk' || isAzBinder ? (
        <TrunkGrid
          col={col}
          items={shown}
          focusKey={focusKey}
          priceSort={isPriceSort(f.sort)}
          onSelect={openCardPage}
          showStatus={azSearching}
          hideToolbar={isAzBinder}
        />
      ) : viewMode === 'binder' ? <BinderView key={col.id} items={shown} allItems={items} pagesSpec={col.pages} onOpen={openCardPage} onMove={(from, to, layout) => { addBox.stay({ focus: false }); dispatch({ type: 'setCards', collectionId: col.id, cards: moveBinderSlot(col.cards, from, to, new Date().toISOString(), layout, col.pages) }); }} priceSort={isPriceSort(f.sort)} /> : <CardTable
        items={shown}
        groupBy={f.groupBy}
        onOpen={openCardPage}
        onToggle={(it) => { addBox.stay({ focus: false }); dispatch({ type: 'toggle', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card) }); }}
        onPickOwnedPrinting={usesNamePrintings(col) ? (it) => setPicking((cur) => (cur?.card.id === it.card.id ? null : it)) : undefined}
        pickingCardId={picking?.card.id}
        renderPicker={(it) => it.card.id === picking?.card.id && usesNamePrintings(col) ? (
          <PrintingPicker
            key={it.card.id}
            card={it.card}
            onClose={() => setPicking(null)}
            onPick={(h) => {
              dispatch({
                type: 'setOwnedPrinting', collectionId: col.id, cardId: it.card.id, rowKey: rowKey(it.card), printingId: h.id,
                printing: { id: h.id, label: h.setName, number: h.setCode, rarity: h.rarity, price: h.price, price1st: h.price1st ?? null, priceLe: h.priceLe ?? null },
              });
              setPicking(null);
            }}
          />
        ) : null}
        onPickSetRarity={usesSetRarityChoice(col) ? (it, p) => dispatch({
          type: 'setOwnedPrinting', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card), printingId: p.id, printing: p, addRarity: true,
        }) : undefined}
        onSetPrinting={usesNamePrintings(col) || !familyForCollection(col) ? undefined : (it, id) => dispatch({ type: 'setOwnedPrinting', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card), printingId: id })}
        onSetEdition={(it, edition) => dispatch({ type: 'setOwnedEdition', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card), edition })}
        onRemove={(col.kind === 'custom' || col.kind === 'binder') ? (it) => {
          if (!confirm(`Remove ${it.card.name} from ${col.name}? It leaves this list for good (reload and sync keep it gone) and does not change the same card in your other collections.`)) return;
          dispatch({ type: 'removeCard', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card) });
        } : undefined}
      />}
      {(col.kind === 'custom' || col.kind === 'binder') && !isAzBinder && shown.length > 0 && (
        <p className="muted small">Tip: tap any card to open its Card Page, where you can mark it Owned, change rarity, edition and copies. Use Remove to drop it from this collection only.</p>
      )}
    </>
  );
}
