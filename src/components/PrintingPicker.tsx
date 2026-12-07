import { useEffect, useMemo, useRef, useState } from 'react';
import { pickerScrollDelta, pickerSets } from '../lib/printing-picker';
import type { PrintingHit } from '../lib/printing-search';
import { getPriceIndex, type PriceIndex } from '../lib/tcgcsv';
import type { Card } from '../lib/types';
import { getCardInfo, type CardInfo } from '../lib/ygo';

function formatPickPrice(h: { price: number | null; price1st?: number | null }): string {
  const unl = h.price != null && h.price > 0 ? `$${h.price}` : '';
  const first = h.price1st != null && h.price1st > 0 ? `1st $${h.price1st}` : '';
  return [unl, first].filter(Boolean).join(' · ') || '—';
}


/**
 * "Which printing do you own?" for one binder row. It renders right under that row, so the row stays in view and nothing
 * scrolls to the top. Level 1 is one row per set (the owned set first). A set with one rarity is picked in one tap;
 * a set with several expands in place (one open at a time). Typing filters by set code or set name (Joey, SDJ).
 */
export function PrintingPicker({ card, onPick, onClose }: { card: Card; onPick: (h: PrintingHit) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [info, setInfo] = useState<CardInfo | null>(null);
  const [idx, setIdx] = useState<PriceIndex | null>(null);
  const [busy, setBusy] = useState(true);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let dead = false;
    setBusy(true);
    Promise.all([getCardInfo(card.name).catch(() => null), getPriceIndex().catch(() => null)])
      .then(([i, x]) => { if (!dead) { setInfo(i); setIdx(x); } })
      .finally(() => { if (!dead) setBusy(false); });
    return () => { dead = true; };
  }, [card.name]);

  const sets = useMemo(() => pickerSets({ info, card, idx, query: q }), [info, card, idx, q]);

  // Close an expanded set that the filter just hid.
  useEffect(() => {
    if (openCode && !sets.some((s) => s.setCode === openCode)) setOpenCode(null);
  }, [sets, openCode]);

  // On open: keep the row under the sticky header and the search box above the bottom edge. Closing scrolls nothing.
  // Measured a frame later so a picker that just closed above this row has already shifted the page.
  useEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => {
      const panel = ref.current;
      const row = panel?.previousElementSibling as HTMLElement | null;
      if (!panel || !row) return;
      const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || 56;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const pr = panel.getBoundingClientRect();
      const dy = pickerScrollDelta({ rowTop: row.getBoundingClientRect().top, panelTop: pr.top, panelBottom: pr.bottom, viewportH: vh, headerH: header });
      if (dy) window.scrollBy({ top: dy, behavior: 'instant' as ScrollBehavior });
    }); });
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
  }, []);

  const tapSet = (setCode: string, rarities: PrintingHit[]) => {
    if (rarities.length === 1) { onPick(rarities[0]); return; }
    setOpenCode((cur) => (cur === setCode ? null : setCode));
  };

  return (
    <div ref={ref} className="panel owned-print-picker inline-picker" role="group" aria-label={`Printing of ${card.name}`}>
      <div className="picker-head">
        <b>Printing of {card.name}</b>
        <button type="button" className="btn ghost" onClick={onClose}>Close</button>
      </div>
      <input
        className="input grow" type="search" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder="Set or code, e.g. Joey or SDJ" aria-label="Filter sets"
        onFocus={(e) => { const el = e.currentTarget; window.setTimeout(() => el.scrollIntoView({ block: 'nearest' }), 300); }}
      />
      {busy && <p className="muted small">Loading printings…</p>}
      <div className="table" style={{ marginTop: 8 }}>
        {sets.map((s) => {
          const open = openCode === s.setCode;
          const many = s.rarities.length > 1;
          return (
            <div key={s.setCode} className={`picker-set ${open ? 'open' : ''} ${s.current ? 'current' : ''}`}>
              <button
                type="button"
                className="row row-as-btn set-row"
                aria-expanded={many ? open : undefined}
                onClick={() => tapSet(s.setCode, s.rarities)}
              >
                <div className="row-main">
                  <span className="row-name">{s.setCode} {s.current && <span className="chip ok">yours</span>}</span>
                  <span className="row-sub">{s.setName || 'set'} · {s.rarities.length} {s.rarities.length === 1 ? 'rarity' : 'rarities'}</span>
                </div>
                {many && <span className="muted small" aria-hidden="true">{open ? '▾' : '▸'}</span>}
              </button>
              {open && many && s.rarities.map((h) => (
                <button key={h.id} type="button" className="row row-as-btn rarity-row" onClick={() => onPick(h)}>
                  <div className="row-main"><span className="row-name">{h.rarity}</span></div>
                  <span className="price mono">{formatPickPrice(h)}</span>
                </button>
              ))}
            </div>
          );
        })}
        {!busy && !sets.length && <p className="muted small">No sets match{q ? ` “${q}”` : ''}.</p>}
      </div>
    </div>
  );
}
