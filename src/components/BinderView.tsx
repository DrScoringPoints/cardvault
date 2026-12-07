import { useMemo, useState } from 'react';
import type { Item } from '../lib/filter';
import { formatCardPrice, numberFor, rarityFor } from '../lib/printings';
import { rarityClass } from '../lib/stats';

/** 9-pocket binder pages. Cards with a sheet page/slot sit in that pocket; the rest fill in order. Tap a pocket to tick it. */
export function BinderView({ items, onToggle, onOpen }: { items: Item[]; onToggle: (it: Item) => void; onOpen: (it: Item) => void }) {
  const pages = useMemo(() => {
    const placed = new Map<number, (Item | null)[]>();
    const loose: Item[] = [];
    for (const it of items) {
      const { page, slot } = it.card;
      if (page && slot && slot >= 1 && slot <= 9) {
        const arr = placed.get(page) ?? Array<Item | null>(9).fill(null);
        if (!arr[slot - 1]) { arr[slot - 1] = it; placed.set(page, arr); continue; }
      }
      loose.push(it);
    }
    const out: (Item | null)[][] = [...placed.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    for (let i = 0; i < loose.length; i += 9) out.push([...loose.slice(i, i + 9), ...Array(Math.max(0, 9 - loose.slice(i, i + 9).length)).fill(null)]);
    return out;
  }, [items]);
  const [p, setP] = useState(0);
  const page = Math.min(p, Math.max(0, pages.length - 1));
  if (!pages.length) return <div className="empty">No cards in this view.</div>;
  const cur = pages[page];
  const owned = cur.filter((x) => x?.card.owned).length, filled = cur.filter(Boolean).length;
  return (
    <section className="binder">
      <div className="binder-nav">
        <button className="btn" disabled={page === 0} onClick={() => setP(page - 1)} aria-label="Previous page">‹</button>
        <span className="mono">Page {page + 1} / {pages.length} · {owned}/{filled}</span>
        <button className="btn" disabled={page >= pages.length - 1} onClick={() => setP(page + 1)} aria-label="Next page">›</button>
      </div>
      <div className="binder-grid">
        {cur.map((it, i) => it ? (
          <div key={i} className={`pocket ${it.card.owned ? 'owned' : ''} ${rarityClass(rarityFor(it.card, it.col))}`}>
            <button className="pocket-main" onClick={() => onToggle(it)} aria-pressed={it.card.owned} aria-label={`${it.card.owned ? 'Mark not owned' : 'Mark owned'}: ${it.card.name}`}>
              <span className="pocket-name">{it.card.name}</span>
              <span className="pocket-sub mono">{numberFor(it.card, it.col)}</span>
              <span className="pocket-sub">{rarityFor(it.card, it.col)}</span>
              <span className="pocket-price mono">{formatCardPrice(it.card, it.col)}</span>
              {it.card.owned && <span className="pocket-check">✓</span>}
            </button>
            <button className="pocket-info" onClick={() => onOpen(it)} aria-label={`Open ${it.card.name}`}>i</button>
          </div>
        ) : <div key={i} className="pocket empty-pocket" aria-hidden />)}
      </div>
    </section>
  );
}
