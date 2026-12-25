import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../lib/useStore';
import { go } from '../lib/useHash';
import { loadCardNames, searchCards } from '../lib/ygo';
import { money } from '../lib/stats';
import { searchCollections, setPath, type SetHit } from '../lib/set-search';
import {
  mergeOnlineCards,
  rankSearchCards,
  searchCardPath,
  searchSetCodePath,
  searchSetCodeQuery,
  shouldOpenSearchPopup,
  type SearchCardHit,
} from '../lib/search-popup';
import { resolveScan } from '../lib/set-code-scan';
import { officialCardName } from '../lib/blgg-art';

export const GLOBAL_SEARCH_PLACEHOLDER = 'Search cards, sets, or codes…';
export const MATCHING_SETS_MAX = 4;

/** vc54: sets matching the query by set code or set name, for the popup's compact "Matching Sets" section. */
export function matchingSetsFor(query: string, collections: Parameters<typeof searchCollections>[1], limit = MATCHING_SETS_MAX): SetHit[] {
  const q = query.trim();
  if (!q) return [];
  // A card printing code such as LOB-001 also points at its set (LOB).
  const code = searchSetCodeQuery(q);
  const hits = searchCollections(q, collections);
  if (code && hits.length === 0) return searchCollections(code.split('-')[0], collections).slice(0, limit);
  return hits.slice(0, limit);
}

/**
 * vc54 (Devin: "It should exist in all menus"): universal search bar in the persistent header.
 * The popup opens ONLY on the Search button or Enter / the Android keyboard Search key, never while typing.
 */
export function GlobalSearchBar({ showScan = false }: { showScan?: boolean } = {}) {
  const { state } = useStore();
  const [query, setQuery] = useState('');
  const [popupQuery, setPopupQuery] = useState<string | null>(null);
  const [popupCards, setPopupCards] = useState<SearchCardHit[]>([]);
  const [popupSets, setPopupSets] = useState<SetHit[]>([]);
  const [popupBusy, setPopupBusy] = useState(false);
  const [popupCode, setPopupCode] = useState<{ code: string; name: string } | null>(null);
  const [scanNote, setScanNote] = useState(false);
  const popupSeq = useRef(0);
  const lastSubmit = useRef(0);

  const submitSearch = (raw?: string) => {
    const value = (raw ?? query).trim();
    if (!shouldOpenSearchPopup('submit', value)) return;
    // Enter can fire both keydown and submit on some WebViews: run once.
    const now = Date.now();
    if (now - lastSubmit.current < 250) return;
    lastSubmit.current = now;
    const q = value;
    const seq = ++popupSeq.current;
    setPopupQuery(q);
    setPopupBusy(true);
    setPopupCode(null);
    setPopupCards([]);
    setPopupSets(matchingSetsFor(q, state.data.collections));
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
      // Bundled card-names.json first; if it is missing, local collections still match and the online fname search fills in.
      let names: string[] = [];
      try { names = (await loadCardNames()) ?? []; } catch { names = []; }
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

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input = e.currentTarget.querySelector('input');
    submitSearch(input ? input.value : undefined);
    input?.blur();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.keyCode === 13) {
      e.preventDefault();
      submitSearch(e.currentTarget.value);
      e.currentTarget.blur();
    }
  };

  const closePopup = () => { popupSeq.current++; setPopupQuery(null); setPopupCards([]); setPopupSets([]); setPopupCode(null); setPopupBusy(false); };
  useEffect(() => {
    if (popupQuery == null) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') closePopup(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popupQuery]);

  const launchScan = () => {
    const btn = document.querySelector<HTMLButtonElement>('button.top-scan');
    if (btn) { btn.click(); return; }
    setScanNote(true);
  };

  const nothing = !popupCode && popupCards.length === 0 && popupSets.length === 0;

  return (
    <div className="global-search" role="search">
      <form className="vault-search-form global-search-form" onSubmit={onSubmit}>
        <input
          type="search"
          className="vault-brass-input global-search-input"
          placeholder={GLOBAL_SEARCH_PLACEHOLDER}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Search cards, sets, or codes"
        />
        {query && (
          <button type="button" className="global-search-clear" onClick={() => setQuery('')} aria-label="Clear search">✕</button>
        )}
        <button type="submit" className="vault-search-btn global-search-btn" aria-label="Search" title="Search">
          <span aria-hidden="true">⌕</span><span className="global-search-btn-label">Search</span>
        </button>
        {showScan && <button type="button" className="vault-search-scan global-search-scan" onClick={launchScan} aria-label="Scan a card to open its card page with price" title="Scan a card">
          <span aria-hidden="true">▣</span><span className="global-search-scan-label">Scan</span>
        </button>}
      </form>

      {popupQuery != null && createPortal(
        <div className="vault-search-backdrop" role="presentation" onClick={closePopup}>
          <div className="vault-search-popup" role="dialog" aria-modal="true" aria-label={'Search results for ' + popupQuery} onClick={(e) => e.stopPropagation()}>
            <div className="vault-search-popup-head">
              <strong>{popupCode ? 'Card printing' : 'Cards matching'} “{popupQuery}”</strong>
              <button type="button" className="vault-search-close" onClick={closePopup} aria-label="Close search results">✕</button>
            </div>
            {popupCode ? (
              <ul className="vault-search-results">
                <li>
                  <button type="button" className="vault-search-result" onClick={() => { const t = popupCode; closePopup(); go(searchSetCodePath(t.name, t.code)); }}>
                    <span className="vault-search-result-name">{officialCardName(popupCode.name)}</span>
                    <span className="vault-search-result-meta mono">{popupCode.code}</span>
                  </button>
                </li>
              </ul>
            ) : popupCards.length > 0 ? (
              <ul className="vault-search-results">
                {popupCards.map((c) => (
                  <li key={c.name}>
                    <button type="button" className="vault-search-result" onClick={() => { closePopup(); go(searchCardPath(c.name)); }}>
                      <span className="vault-search-result-name">{officialCardName(c.name)}</span>
                      <span className="vault-search-result-meta mono">{c.owned ? 'Owned · ' : ''}{c.price != null ? money(c.price) : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : nothing && !popupBusy ? (
              <p className="muted small">No cards or sets match.</p>
            ) : popupCards.length === 0 && popupBusy ? (
              <p className="muted small">Searching…</p>
            ) : null}
            {popupSets.length > 0 && (
              <div className="global-search-sets" aria-label="Matching Sets">
                <div className="global-search-sets-head mono">Matching Sets</div>
                <div className="global-search-sets-list">
                  {popupSets.map((h) => (
                    <button key={h.id} type="button" className="global-search-set-chip" onClick={() => { closePopup(); go(setPath(h)); }}>
                      {h.setCode && <span className="mono">{h.setCode}</span>}
                      <span className="global-search-set-name">{h.name}</span>
                    </button>
                  ))}
                </div>
              </div>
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
