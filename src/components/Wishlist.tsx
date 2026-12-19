import { useEffect, useState } from 'react';
import { useStayInAddBox } from '../lib/stay-in-add-box';
import { useStore } from '../lib/useStore';
import { getCardInfo, type CardInfo } from '../lib/ygo';
import { liveWishes, newId, wishLow, wishText } from '../lib/wishlist';
import { money } from '../lib/stats';
import { go } from '../lib/useHash';
import type { WishItem } from '../lib/types';
import { CardPicker } from './CardPicker';
import { ShareButton } from './ShareBox';
import { Empty } from './ui';

export function Wishlist() {
  const { state, dispatch } = useStore();
  const items = liveWishes(state.data.wishlist).sort((a, b) => a.name.localeCompare(b.name));
  const [infos, setInfos] = useState<Record<string, CardInfo | null>>({});
  const [target, setTarget] = useState('');
  const [edition, setEdition] = useState<WishItem['edition']>('any');
  const names = [...new Set(items.map((w) => w.name))].join('|');

  useEffect(() => {
    let dead = false;
    (async () => {
      for (const n of names ? names.split('|') : []) {
        if (dead || n in infos) continue;
        const info = await getCardInfo(n).catch(() => null);
        if (!dead) setInfos((m) => ({ ...m, [n]: info }));
      }
    })();
    return () => { dead = true; };
  }, [names]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = items.map((w) => ({ w, low: wishLow(w, infos[w.name]) }));
  const hits = rows.filter((r) => r.low && r.low.price <= r.w.target);
  const t = parseFloat(target);

  return (
    <>
      <h1 className="title">Wishlist</h1>
      <p className="muted small">Cards you want at a target price. Current low is the TCGplayer market price (the same tcgcsv prices as the rest of the app) for the printing you picked, or the cheapest printing for "any". 1st Ed wishes use the 1st Edition price where one is listed, else Unlimited. Limited Edition wishes use the Limited price. Synced with your collection.</p>
      <section className="panel">
        <h2>Add a card</h2>
        <div className="filters">
          <input className="input" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Target $" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Target price" style={{ maxWidth: 130 }} />
          <select className="input" value={edition} onChange={(e) => setEdition(e.target.value as WishItem['edition'])} aria-label="Edition">
            <option value="any">Any edition</option><option value="unl">Unlimited</option><option value="1st">1st Edition</option><option value="le">Limited Edition</option>
          </select>
        </div>
        {!(t > 0) ? <p className="muted small">Enter a target price first, then search the card.</p> : (
          <CardPicker allowAny placeholder="Search a card to want…" onPick={(info, p) => {
            const ts = new Date().toISOString();
            dispatch({ type: 'putWish', item: { id: newId(), name: info.name, setCode: p?.setCode ?? '', rarity: p?.rarity ?? '', edition, target: Math.round(t * 100) / 100, addedAt: ts, updatedAt: ts } });
            setInfos((m) => ({ ...m, [info.name]: info }));
          }} />
        )}
      </section>
      <section className="needs-summary">
        <div><b>{items.length}</b> wanted</div>
        <div><b className={hits.length ? 'ok' : ''}>{hits.length}</b> at or under target</div>
        <ShareButton title="Want list" text={() => wishText(state.data.wishlist ?? [])} disabled={!items.length} />
      </section>
      {!items.length && <Empty>Nothing on the wishlist yet. Add from here or from any card page.</Empty>}
      <div className="table">
        {rows.map(({ w, low }) => {
          const hit = low && low.price <= w.target;
          return (
            <div key={w.id} className={`vault-wish-card ${hit ? 'is-hit' : ''}`}>
              <div className="vault-wish-top">
                <button type="button" className="vault-wish-name-btn" onClick={() => go(`/card/${encodeURIComponent(w.name)}`)}>
                  <span className="vault-wish-name">{w.name}</span>
                </button>
                <span className="vault-wish-price mono" title="Current low">{infos[w.name] === undefined ? '…' : low ? money(low.price) : 'no price'}</span>
              </div>
              <div className="vault-wish-chips">
                <span className="chip mono">{w.setCode || 'any printing'}</span>
                {w.rarity && <span className="chip">{w.rarity}</span>}
                {w.edition !== 'any' && <span className="chip">{w.edition === '1st' ? '1st Ed' : w.edition === 'le' ? 'Limited Edition' : 'Unlimited'}</span>}
              </div>
              <div className="vault-wish-controls">
                <label className="vault-wish-target mono small">Target ≤ <input className="input tiny" type="number" step="0.01" min="0" defaultValue={w.target} aria-label={`Target for ${w.name}`}
                  onBlur={(e) => { const v = parseFloat(e.target.value); if (v > 0 && v !== w.target) dispatch({ type: 'putWish', item: { ...w, target: Math.round(v * 100) / 100, updatedAt: new Date().toISOString() } }); }} /></label>
                <span className={`vault-wish-status small ${hit ? 'ok' : 'muted'}`}>
                  {hit ? '✓ At Target' : low ? `${money(low.price - w.target)} over` : ''}
                </span>
                <button type="button" className="btn ghost small" onClick={() => dispatch({ type: 'putWish', item: { ...w, deleted: true, updatedAt: new Date().toISOString() } })} aria-label={`Remove ${w.name}`}>Remove</button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Small "Add to wishlist" form for a card page. */
export function AddToWishlist({ name, printings }: { name: string; printings: { setCode: string; rarity: string; price: number | null }[] }) {
  const { state, dispatch } = useStore();
  const addBox = useStayInAddBox();
  const [sel, setSel] = useState('');
  const [target, setTarget] = useState('');
  const [edition, setEdition] = useState<WishItem['edition']>('any');
  const existing = liveWishes(state.data.wishlist).filter((w) => w.name.toLowerCase() === name.toLowerCase());
  const t = parseFloat(target);
  return (
    <div className="filters" style={{ marginTop: 8 }}>
      <select className="input" value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Printing to want">
        <option value="">Any printing</option>
        {printings.map((p, i) => <option key={i} value={`${p.setCode}|${p.rarity}`}>{p.setCode} · {p.rarity}{p.price != null ? ` · $${p.price}` : ''}</option>)}
      </select>
      <select className="input" value={edition} onChange={(e) => setEdition(e.target.value as WishItem['edition'])} aria-label="Edition">
        <option value="any">Any edition</option><option value="unl">Unlimited</option><option value="1st">1st Edition</option><option value="le">Limited Edition</option>
      </select>
      <input ref={addBox.ref} className="input" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Target $" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Target price" style={{ maxWidth: 120 }} />
      <button className="btn" disabled={!(t > 0)} onClick={() => {
        const [setCode = '', rarity = ''] = sel ? sel.split('|') : [];
        const ts = new Date().toISOString();
        addBox.stay({ focus: true });
        dispatch({ type: 'putWish', item: { id: newId(), name, setCode, rarity, edition, target: Math.round(t * 100) / 100, addedAt: ts, updatedAt: ts } });
      }}>Add to wishlist</button>
      {existing.length > 0 && <a className="muted small" href="#/wishlist">On your wishlist ({existing.length}) →</a>}
    </div>
  );
}
