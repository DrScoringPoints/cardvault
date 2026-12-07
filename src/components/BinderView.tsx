import { useEffect, useMemo, useRef, useState } from 'react';
import { buildBinderPages, clampMoveTo, maxMovePage, type BinderPage, type SlotPos } from '../lib/binder-slots';
import type { Item } from '../lib/filter';
import { formatCardPrice, numberFor, rarityFor } from '../lib/printings';
import { rarityClass } from '../lib/stats';

const scrollY = () => (typeof window === 'undefined' ? 0 : window.scrollY);

/** 9-pocket binder pages. Drag a card to another pocket on this page, or Move it to a page and slot. */
export function BinderView({
  items, pagesSpec, onToggle, onOpen, onMove,
}: {
  items: Item[];
  pagesSpec?: string | null;
  onToggle: (it: Item) => void;
  onOpen: (it: Item) => void;
  onMove: (from: SlotPos, to: SlotPos, layout: BinderPage[]) => void;
}) {
  const pages = useMemo(() => buildBinderPages(items, pagesSpec), [items, pagesSpec]);
  const cap = maxMovePage(pages, pagesSpec);
  const [page, setPage] = useState(() => pages[0]?.page ?? 1);
  const [drag, setDrag] = useState<{ from: SlotPos; x: number; y: number; name: string } | null>(null);
  const [over, setOver] = useState<SlotPos | null>(null);
  const [moving, setMoving] = useState<{ item: Item; from: SlotPos } | null>(null);
  const [destPage, setDestPage] = useState('');
  const [destSlot, setDestSlot] = useState('1');
  const holdY = useRef(0);
  const dragFrom = useRef<SlotPos | null>(null);

  useEffect(() => {
    if (!pages.some((p) => p.page === page)) setPage(pages[0]?.page ?? 1);
  }, [pages, page]);

  if (!pages.length) return <div className="empty">No cards in this view.</div>;
  const idx = Math.max(0, pages.findIndex((p) => p.page === page));
  const cur = pages[idx] ?? pages[0];
  const owned = cur.pockets.filter((x) => x?.card.owned).length, filled = cur.pockets.filter(Boolean).length;
  const prev = pages[idx - 1];
  const next = pages[idx + 1];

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
    holdY.current = scrollY();
    dragFrom.current = from;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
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
    if (!moving) return;
    const to = clampMoveTo({ page: Number(destPage), slot: Number(destSlot) }, cap);
    if (!to) return;
    onMove(moving.from, to, pages);
    setPage(to.page);
    setMoving(null);
  };

  return (
    <section className={`binder${drag ? ' is-dragging' : ''}`}>
      <div className="binder-nav">
        <button className="btn" disabled={!prev} onClick={() => prev && setPage(prev.page)} aria-label="Previous page">‹</button>
        <span className="mono">Page {cur.page}{pages.length > 1 ? ` / ${pages[pages.length - 1].page}` : ''} · {owned}/{filled}</span>
        <button className="btn" disabled={!next} onClick={() => next && setPage(next.page)} aria-label="Next page">›</button>
      </div>
      <div className="binder-grid" onPointerMove={drag ? onDragMove : undefined} onPointerUp={drag ? endDrag : undefined} onPointerCancel={drag ? endDrag : undefined}>
        {cur.pockets.map((it, i) => {
          const slot = i + 1;
          const pos = { page: cur.page, slot };
          const isOver = over?.page === cur.page && over?.slot === slot;
          const isSource = drag && drag.from.page === cur.page && drag.from.slot === slot;
          return it ? (
            <div
              key={it.card.id}
              className={`pocket ${it.card.owned ? 'owned' : ''} ${rarityClass(rarityFor(it.card, it.col))}${isOver ? ' drop-target' : ''}${isSource ? ' drag-source' : ''}`}
              data-page={cur.page}
              data-slot={slot}
            >
              <button type="button" className="pocket-handle" aria-label={`Drag ${it.card.name} to another slot on this page`} onPointerDown={(e) => startDrag(e, pos, it.card.name)}>⠿</button>
              <button type="button" className="pocket-main" onClick={() => onToggle(it)} aria-pressed={it.card.owned} aria-label={`${it.card.owned ? 'Mark not owned' : 'Mark owned'}: ${it.card.name}`}>
                <span className="pocket-name">{it.card.name}</span>
                <span className="pocket-sub mono">{numberFor(it.card, it.col)}</span>
                <span className="pocket-sub">{rarityFor(it.card, it.col)}</span>
                <span className="pocket-price mono">{formatCardPrice(it.card, it.col)}</span>
                {it.card.owned && <span className="pocket-check">✓</span>}
              </button>
              <button type="button" className="pocket-move" onClick={() => openMove(it, pos)}>Move</button>
              <button type="button" className="pocket-info" onClick={() => onOpen(it)} aria-label={`Open ${it.card.name}`}>i</button>
            </div>
          ) : (
            <div
              key={`empty-${cur.page}-${slot}`}
              className={`pocket empty-pocket${isOver ? ' drop-target' : ''}`}
              data-page={cur.page}
              data-slot={slot}
              aria-label={`Empty slot ${slot} on page ${cur.page}`}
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
            <p className="muted small">Now on page {moving.from.page}, slot {moving.from.slot}. Pick a page and slot — including several pages away, up to page {cap}.</p>
            <label className="binder-move-field">
              Page
              <input className="input" type="number" min={1} max={cap} inputMode="numeric" value={destPage} onChange={(e) => setDestPage(e.target.value)} aria-label="Target page" />
            </label>
            <label className="binder-move-field">
              Slot
              <select className="input" value={destSlot} onChange={(e) => setDestSlot(e.target.value)} aria-label="Target slot">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <div className="hero-actions" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              <button type="button" className="btn" onClick={() => setMoving(null)}>Cancel</button>
              <button type="button" className="btn primary" onClick={confirmMove} disabled={!clampMoveTo({ page: Number(destPage), slot: Number(destSlot) }, cap)}>Move</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
