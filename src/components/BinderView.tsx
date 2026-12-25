import { ExtArtImg } from './ExtArtImg';
import { extendedArtProductForRow } from '../lib/extended-art';
import { blggScanProduct, officialCardName, replicaReplacement } from '../lib/blgg-art';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getCachedCardId, hydrateCachedCardIds } from '../lib/card-art';
import { buildBinderPages, maxMovePage, parseMoveTo, type BinderPage, type SlotPos } from '../lib/binder-slots';
import { sortPriceLabel, type Item } from '../lib/filter';
import { numberFor, rarityFor } from '../lib/printings';
import { rarityClass } from '../lib/stats';

const scrollY = () => (typeof window === 'undefined' ? 0 : window.scrollY);

/** 9-pocket binder pages. Drag a card to another pocket on this page, or Move it to a page and slot. */
export function BinderView({
  items, allItems, pagesSpec, onOpen, onMove, priceSort,
}: {
  items: Item[];
  allItems?: Item[];
  pagesSpec?: string | null;
  onOpen: (it: Item) => void;
  onMove: (from: SlotPos, to: SlotPos, layout: BinderPage[]) => void;
  priceSort?: boolean;
}) {
  const layoutItems = allItems ?? items;
  const pages = useMemo(() => buildBinderPages(layoutItems, pagesSpec), [layoutItems, pagesSpec]);
  const visible = useMemo(() => new Set(items.map((it) => it.card.id)), [items]);
  const cap = maxMovePage(pages, pagesSpec);
  const [page, setPage] = useState(() => pages[0]?.page ?? 1);
  const [drag, setDrag] = useState<{ from: SlotPos; x: number; y: number; name: string } | null>(null);
  const [over, setOver] = useState<SlotPos | null>(null);
  const [moving, setMoving] = useState<{ item: Item; from: SlotPos } | null>(null);
  const [destPage, setDestPage] = useState('');
  const [destSlot, setDestSlot] = useState('1');
  const [, setArtTick] = useState(0);
  useEffect(() => { let dead = false; void hydrateCachedCardIds().then(() => { if (!dead) setArtTick((n) => n + 1); }); return () => { dead = true; }; }, []);
  const holdY = useRef(0);
  const dragFrom = useRef<SlotPos | null>(null);

  useEffect(() => {
    if (!pages.some((p) => p.page === page)) setPage(pages[0]?.page ?? 1);
  }, [pages, page]);

  if (!pages.length) return <div className="empty">No cards in this view.</div>;
  const idx = Math.max(0, pages.findIndex((p) => p.page === page));
  const cur = pages[idx] ?? pages[0];
  const visiblePockets = cur.pockets.filter((x) => x && visible.has(x.card.id));
  const owned = visiblePockets.filter((x) => x?.card.owned).length, filled = visiblePockets.length;
  const prev = pages[idx - 1];
  const next = pages[idx + 1];
  const dest = parseMoveTo(destPage, destSlot, cap);

  const posAtPoint = (x: number, y: number): SlotPos | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-slot]') as HTMLElement | null;
    if (!el) return null;
    const p = Number(el.dataset.page), s = Number(el.dataset.slot);
    return p >= 1 && s >= 1 && s <= 9 ? { page: p, slot: s } : null;
  };

  const startDrag = (e: React.PointerEvent, from: SlotPos, name: string) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget as HTMLElement;
    const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || 56;
    const top = handle.getBoundingClientRect().top;
    if (top < headerH + 8) window.scrollBy(0, top - headerH - 8);
    holdY.current = scrollY();
    dragFrom.current = from;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add('binder-dragging');
    setDrag({ from, x: e.clientX, y: e.clientY, name });
    setOver(from);
  };
  const onDragMove = (e: React.PointerEvent) => {
    if (!dragFrom.current) return;
    e.preventDefault();
    const to = posAtPoint(e.clientX, e.clientY);
    setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY } : d));
    setOver(to);
    if (scrollY() !== holdY.current) window.scrollTo(0, holdY.current);
  };
  const endDrag = (e: React.PointerEvent) => {
    if (!dragFrom.current) return;
    const from = dragFrom.current;
    const to = posAtPoint(e.clientX, e.clientY);
    dragFrom.current = null;
    document.body.classList.remove('binder-dragging');
    if (scrollY() !== holdY.current) window.scrollTo(0, holdY.current);
    setDrag(null);
    setOver(null);
    if (to) onMove(from, to, pages);
  };

  const openMove = (item: Item, from: SlotPos) => {
    setMoving({ item, from });
    setDestPage(String(from.page));
    setDestSlot(String(from.slot));
  };
  const confirmMove = () => {
    if (!moving || !('ok' in dest)) return;
    onMove(moving.from, dest.ok, pages);
    setPage(dest.ok.page);
    setMoving(null);
  };

  return (
    <section className={`binder${drag ? ' is-dragging' : ''}`}>
      <div className="binder-nav">
        <button className="btn" disabled={!prev} onClick={() => prev && setPage(prev.page)} aria-label="Previous page">‹</button>
        <span className="binder-page-pill mono">
          {pages.length > 1 ? (
            <select
              className="binder-page-select mono"
              aria-label="Jump to binder page"
              value={cur.page}
              onChange={(e) => setPage(Number(e.target.value))}
            >
              {pages.map((p) => (
                <option key={p.page} value={p.page}>Page {p.page} of {pages[pages.length - 1].page}</option>
              ))}
            </select>
          ) : (
            <>Page {cur.page}</>
          )}
          <span className="binder-page-count"> · {owned}/{filled}</span>
        </span>
        <button className="btn" disabled={!next} onClick={() => next && setPage(next.page)} aria-label="Next page">›</button>
      </div>
      <div className="binder-grid" onPointerMove={drag ? onDragMove : undefined} onPointerUp={drag ? endDrag : undefined} onPointerCancel={drag ? endDrag : undefined}>
        {cur.pockets.map((it, i) => {
          const slot = i + 1;
          const pos = { page: cur.page, slot };
          const isOver = over?.page === cur.page && over?.slot === slot;
          const isSource = drag && drag.from.page === cur.page && drag.from.slot === slot;
          const shown = it && visible.has(it.card.id) ? it : null;
          const hidden = Boolean(it && !shown);
          if (shown) {
            return (
              <div
                key={shown.card.id}
                className={`pocket${getCachedCardId(shown.card.name) ? ' has-art' : ''}${priceSort ? ' price-sorted' : ''} ${shown.card.owned ? 'owned' : ''} ${rarityClass(rarityFor(shown.card, shown.col))}${isOver ? ' drop-target' : ''}${isSource ? ' drag-source' : ''}`}
                data-page={cur.page}
                data-slot={slot}
              >
                <button type="button" className="pocket-handle" aria-label={`Drag ${shown.card.name} to another slot on this page`} onPointerDown={(e) => startDrag(e, pos, shown.card.name)}>⠿</button>
                <button type="button" className="pocket-main" onClick={() => onOpen(shown)} aria-label={`Open ${shown.card.name} card page`}>
                  {getCachedCardId(shown.card.name) || extendedArtProductForRow(shown.card) ? (
                    <ExtArtImg
                      productId={extendedArtProductForRow(shown.card) ?? blggScanProduct(numberFor(shown.card, shown.col), rarityFor(shown.card, shown.col)) ?? replicaReplacement(getCachedCardId(shown.card.name) ?? undefined)}
                      small
                      fallback={getCachedCardId(shown.card.name) ? `https://images.ygoprodeck.com/images/cards_small/${getCachedCardId(shown.card.name)}.jpg` : null}
                      alt=""
                      className="pocket-art"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : null}
                  <span className="pocket-name">{officialCardName(shown.card.name)}</span>
                  <span className="pocket-sub mono">{numberFor(shown.card, shown.col)}</span>
                  <span className="pocket-sub">{rarityFor(shown.card, shown.col)}</span>
                  {priceSort && <span className={"pocket-price mono pocket-sort-price" + (sortPriceLabel(shown) === '—' ? ' is-unpriced' : '')} data-sort-price>{sortPriceLabel(shown)}</span>}
                  {shown.card.owned && <span className="pocket-check">✓</span>}
                </button>
                <button type="button" className="pocket-move" onClick={() => openMove(shown, pos)}>Move</button>
                <button type="button" className="pocket-info" onClick={() => onOpen(shown)} aria-label={`Open ${shown.card.name}`}>i</button>
              </div>
            );
          }
          return (
            <div
              key={`empty-${cur.page}-${slot}`}
              className={`pocket empty-pocket${hidden ? ' hidden-pocket' : ''}${isOver ? ' drop-target' : ''}`}
              data-page={cur.page}
              data-slot={slot}
              aria-label={hidden ? `Occupied slot ${slot} on page ${cur.page}, hidden by filter` : `Empty slot ${slot} on page ${cur.page}`}
            />
          );
        })}
      </div>
      {drag && (
        <div className="pocket-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden>
          {drag.name}
        </div>
      )}
      {moving && (
        <div className="binder-move" role="dialog" aria-modal="true" aria-labelledby="binder-move-title">
          <div className="binder-move-card">
            <h2 id="binder-move-title">Move {moving.item.card.name}</h2>
            <p className="muted small">Now on page {moving.from.page}, slot {moving.from.slot}. Pick a whole page number from 1 to {cap} and a slot. Pages in this set go up to page {cap}.</p>
            <label className="binder-move-field">
              Page
              <input
                className="input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                value={destPage}
                onChange={(e) => setDestPage(e.target.value)}
                aria-label="Target page"
                aria-invalid={'error' in dest}
                aria-describedby={'error' in dest ? 'binder-move-error' : undefined}
              />
            </label>
            <label className="binder-move-field">
              Slot
              <select className="input" value={destSlot} onChange={(e) => setDestSlot(e.target.value)} aria-label="Target slot">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            {'error' in dest ? <p id="binder-move-error" className="binder-move-error" role="alert">{dest.error}</p> : null}
            <div className="hero-actions" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              <button type="button" className="btn" onClick={() => setMoving(null)}>Cancel</button>
              <button type="button" className="btn primary" onClick={confirmMove} disabled={!('ok' in dest)}>Move</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
