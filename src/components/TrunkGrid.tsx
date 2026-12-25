import { ExtArtImg } from './ExtArtImg';
import { extendedArtProductForRow } from '../lib/extended-art';
import { blggScanProduct, officialCardName, replicaReplacement } from '../lib/blgg-art';
import { useEffect, useRef, useState } from 'react';
import { sortPriceLabel, type Item } from '../lib/filter';
import type { Collection } from '../lib/types';
import { rowKey } from '../lib/row-identity';
import { numberFor, rarityFor } from '../lib/printings';
import { rarityClass } from '../lib/stats';
import { getCachedCardId, hydrateCachedCardIds, loadSetArtIds, resolveCardArtId } from '../lib/card-art';
import { ygoSmallImageUrl } from '../lib/vault-icons';
import { playCardFlip } from '../lib/vault-audio';

function shortRarityLabel(r: string): string {
  const s = r.trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low.includes('quarter century')) return 'QCSR';
  if (low.includes('starlight')) return 'SLR';
  if (low.includes('collector')) return 'CR';
  if (low.includes('ghost')) return 'GR';
  if (low.includes('ultimate')) return 'UTR';
  if (low.includes('prismatic')) return 'PSR';
  if (low.includes('secret')) return 'SCR';
  if (low.includes('ultra')) return 'UR';
  if (low.includes('super')) return 'SR';
  if (low.includes('gold')) return 'GUR';
  if (low.includes('rare') && !low.includes('common')) return 'R';
  if (low.includes('common')) return 'C';
  return s.slice(0, 6);
}

function TrunkCardTile({
  item,
  artVersion,
  spotlight,
  sortPrice,
  showStatus,
  onSelect,
}: {
  item: Item;
  artVersion: number;
  showStatus?: boolean;
  hideToolbar?: boolean;
  spotlight: boolean;
  sortPrice?: boolean;
  onSelect: (it: Item) => void;
}) {
  const [id, setId] = useState<number | null>(() => getCachedCardId(item.card.name));
  const tileRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const cached = getCachedCardId(item.card.name);
    if (cached != null) {
      setId(cached);
      return;
    }
    const el = tileRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let dead = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void resolveCardArtId(item.card.name).then((found) => {
          if (!dead && found) setId(found);
        });
      },
      { rootMargin: '220px' },
    );
    io.observe(el);
    return () => { dead = true; io.disconnect(); };
  }, [item.card.name, artVersion]);

  useEffect(() => {
    if (spotlight && tileRef.current) {
      tileRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [spotlight]);

  const owned = Boolean(item.card.owned);
  const rar = rarityFor(item.card, item.col);
  const num = numberFor(item.card, item.col);

  return (
    <button
      ref={tileRef}
      type="button"
      className={`trunk-card ${owned ? 'is-owned' : 'is-missing'} ${rarityClass(rar)} ${spotlight ? 'is-spotlight' : ''}`}
      onClick={() => { playCardFlip(); onSelect(item); }}
      aria-label={`${item.card.name} (${owned ? 'Owned' : 'Not owned'})`}
      data-row-key={rowKey(item.card)}
    >
      <div className="trunk-card-artbox">
        {id || extendedArtProductForRow(item.card) ? (
          <ExtArtImg
            productId={extendedArtProductForRow(item.card) ?? blggScanProduct(num, rar) ?? replicaReplacement(id ?? undefined)}
            small
            fallback={id ? ygoSmallImageUrl(id) : null}
            alt={item.card.name}
            className="trunk-card-img"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="trunk-card-fallback">
            <span className="trunk-card-fallback-name">{officialCardName(item.card.name)}</span>
          </div>
        )}
        {owned && <span className="trunk-owned-dot" aria-hidden>✓</span>}
        {showStatus && <span className={'trunk-az-status ' + (owned ? 'is-owned' : 'is-needed')}>{owned ? 'Owned' : 'Needed'}</span>}
        {rar && <span className={`trunk-rar-pill ${rarityClass(rar)}`}>{shortRarityLabel(rar)}</span>}
        {sortPrice
          ? <span className={`trunk-price-pill trunk-sort-price mono${sortPriceLabel(item) === '—' ? ' is-unpriced' : ''}`} data-sort-price>{sortPriceLabel(item)}</span>
          : null}
      </div>
      <div className="trunk-card-meta">
        <span className="trunk-card-name">{officialCardName(item.card.name)}</span>
        <span className="trunk-card-num mono">{num}</span>
      </div>
    </button>
  );
}

export function TrunkGrid({
  col,
  items,
  focusKey,
  onSelect,
  priceSort,
  showStatus,
  hideToolbar,
}: {
  col: Collection;
  items: Item[];
  focusKey?: string;
  onSelect: (it: Item) => void;
  hideToolbar?: boolean;
  /** vc57: A to Z search results label each tile Owned / Needed. */
  showStatus?: boolean;
  priceSort?: boolean;
}) {
  const [artVersion, setArtVersion] = useState(0);
  const [density, setDensity] = useState<'compact' | 'standard'>(() => {
    try { return localStorage.getItem('cardvault-trunk-density') === 'compact' ? 'compact' : 'standard'; } catch { return 'standard'; }
  });
  const focusedOnce = useRef('');

  // Load all set card IDs in ONE cached YGOPRODeck request (or IDB cache for binders).
  useEffect(() => {
    let dead = false;
    void hydrateCachedCardIds().then(() => {
      if (!dead) setArtVersion((v) => v + 1);
    });
    if (col.kind === 'set') {
      void loadSetArtIds(col.name).then(() => {
        if (!dead) setArtVersion((v) => v + 1);
      });
    }
    return () => { dead = true; };
  }, [col.id, col.kind, col.name]);

  // If jumped here from Scanner (?focus=...), spotlight and auto-open the Vault Card Sheet!
  useEffect(() => {
    if (!focusKey || focusedOnce.current === focusKey || !items.length) return;
    const target = focusKey.toLowerCase();
    const match = items.find(
      (it) =>
        rowKey(it.card) === target ||
        it.card.number.toLowerCase() === target ||
        it.card.name.toLowerCase() === target,
    );
    if (match) {
      focusedOnce.current = focusKey;
      onSelect(match);
    }
  }, [focusKey, items, onSelect]);

  const setDens = (d: 'compact' | 'standard') => {
    setDensity(d);
    try { localStorage.setItem('cardvault-trunk-density', d); } catch { /* ignore */ }
  };

  if (!items.length) return <div className="empty">No cards match the current filter.</div>;

  const focusLower = (focusKey ?? '').toLowerCase();

  return (
    <section className="trunk-wrap">
      {!hideToolbar && <div className="trunk-toolbar">
        <span className="muted small">
          Tap any card to open its <strong>Card Page</strong> and edit Owned, rarity &amp; values
        </span>
        <div className="trunk-density" role="group" aria-label="Grid density">
          <button type="button" className={`chip ${density === 'standard' ? 'on' : ''}`} onClick={() => setDens('standard')}>7–8 / row</button>
          <button type="button" className={`chip ${density === 'compact' ? 'on' : ''}`} onClick={() => setDens('compact')}>10 / row</button>
        </div>
      </div>}

      <div className={`trunk-grid density-${density}`}>
        {items.map((it) => {
          const rk = rowKey(it.card);
          const isSpot = Boolean(
            focusLower &&
            (rk === focusLower || it.card.number.toLowerCase() === focusLower || it.card.name.toLowerCase() === focusLower),
          );
          return (
            <TrunkCardTile
              key={`${it.col.id}:${it.card.id}:${rk}`}
              item={it}
              artVersion={artVersion}
              spotlight={isSpot}
              sortPrice={priceSort}
              showStatus={showStatus}
              onSelect={onSelect}
            />
          );
        })}
      </div>
    </section>
  );
}
