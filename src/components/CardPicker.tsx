import { useEffect, useState } from 'react';
import { searchCards, type CardInfo, type Printing } from '../lib/ygo';
import { money } from '../lib/stats';
import { useStayInAddBox } from '../lib/stay-in-add-box';

/** Type a few words, pick a card, then pick a printing (or "any"). Used by the wishlist and the box log. */
export function CardPicker({ onPick, allowAny, placeholder = 'Card name…', setHint }: {
  onPick: (info: CardInfo, printing: Printing | null) => void; allowAny?: boolean; placeholder?: string; setHint?: string;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CardInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [chosen, setChosen] = useState<CardInfo | null>(null);
  const addBox = useStayInAddBox();
  const finishPick = (info: CardInfo, printing: Printing | null) => {
    onPick(info, printing);
    addBox.stay({ focus: true });
    setChosen(null);
  };

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2 || chosen) { setHits([]); return; }
    let dead = false;
    const t = setTimeout(() => {
      setBusy(true); setErr('');
      searchCards(term, 0, 12).then((r) => { if (!dead) setHits(r.cards); })
        .catch((e: Error) => { if (!dead) setErr(e.message); })
        .finally(() => { if (!dead) setBusy(false); });
    }, 300);
    return () => { dead = true; clearTimeout(t); };
  }, [q, chosen]);

  if (chosen) {
    const hint = setHint?.trim().toLowerCase();
    const printings = [...chosen.printings].sort((a, b) => {
      const ha = hint && (a.setName.toLowerCase().includes(hint) || a.setCode.toLowerCase().startsWith(hint)) ? 0 : 1;
      const hb = hint && (b.setName.toLowerCase().includes(hint) || b.setCode.toLowerCase().startsWith(hint)) ? 0 : 1;
      return ha - hb;
    });
    return (
      <div className="picker">
        <div className="picker-head"><b>{chosen.name}</b> <button className="btn ghost small" onClick={() => setChosen(null)}>Change</button></div>
        <div className="table">
          {allowAny && <button className="row row-as-btn" onClick={() => finishPick(chosen, null)}><span className="row-name">Any printing</span></button>}
          {printings.map((p, i) => (
            <button key={`${p.setCode}-${p.rarity}-${i}`} className="row row-as-btn" onClick={() => finishPick(chosen, p)}>
              <div className="row-main"><span className="row-name">{p.setName}</span><span className="row-sub mono">{p.setCode} · {p.rarity}</span></div>
              <span className="price mono">{money(p.price)}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="picker">
      <input ref={addBox.ref} className="input grow" type="search" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} aria-label={placeholder} />
      {busy && <span className="muted small">Searching…</span>}
      {err && <div className="warn small">{err}</div>}
      {hits.length > 0 && (
        <div className="table">
          {hits.map((c) => (
            <button key={c.id} className="row row-as-btn" onClick={() => setChosen(c)}>
              <div className="row-main"><span className="row-name">{c.name}</span><span className="row-sub">{c.printings.length} printings</span></div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
