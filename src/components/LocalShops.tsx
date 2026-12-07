import { useState } from 'react';
import { agoLabel, cachedShopResult, checkShopCached } from '../lib/shop-cache';
import { defaultHttp, getShopRadius, hasNativeShops, searchLink, setShopRadius, shopsWithin, type Http, type Listing } from '../lib/shops';
import { money } from '../lib/stats';

type ShopState = { s: 'idle' } | { s: 'loading' } | { s: 'ok'; listings: Listing[]; at?: number } | { s: 'blocked'; why: string; at?: number };

/** "Check local shops": live stock from shops that answer, search links for the rest. Never shows stock a shop didn't return. */
export function LocalShops({ name, myCodes }: { name: string; myCodes: string[] }) {
  const [radius, setRadius] = useState(getShopRadius);
  const shops = shopsWithin(radius);
  // Last answers (6 h for stock, 24 h for a shop that said no) show right away; Check asks the shops again.
  const [state, setState] = useState<Record<string, ShopState>>(() => {
    const out: Record<string, ShopState> = {};
    for (const s of shopsWithin(getShopRadius())) {
      if (!s.query) continue;
      const hit = cachedShopResult(localStorage, s, name);
      if (hit) out[s.id] = hit;
    }
    return out;
  });
  const [ran, setRan] = useState(() => Object.keys(state).length > 0);
  const codes = new Set(myCodes.map((c) => c.toUpperCase()));

  const run = async () => {
    setRan(true);
    const base = defaultHttp();
    const memo = new Map<string, ReturnType<Http>>();
    const http: Http = (r) => { const k = `${r.method} ${r.url} ${r.body ?? ''}`; if (!memo.has(k)) memo.set(k, base(r)); return memo.get(k)!; };
    const live = shops.filter((s) => s.query);
    setState((m) => ({ ...m, ...Object.fromEntries(live.map((s) => [s.id, { s: 'loading' } as ShopState])) }));
    await Promise.all(live.map(async (s) => {
      try {
        const res = await checkShopCached(localStorage, s, name, http, { force: true });
        setState((m) => ({ ...m, [s.id]: res }));
      } catch (e) {
        const why = hasNativeShops() ? `Couldn't reach the shop (${(e as Error).message || 'network'}).` : 'The browser blocked this request (CORS). Use the search link, or the phone app for live stock.';
        setState((m) => ({ ...m, [s.id]: { s: 'blocked', why } }));
      }
    }));
  };

  return (
    <section className="panel">
      <h2>Check local shops</h2>
      <p className="muted small">Card shops within
        <select className="input tiny" value={radius} aria-label="Radius in miles" onChange={(e) => { const n = Number(e.target.value); setRadius(n); setShopRadius(n); }}>
          {[10, 25, 50, 75, 100].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        miles of Goodyear, closest first (straight-line miles). Same shops as your weekly Valley card hunt. Stock shows what a shop's site last returned (time shown, kept 6 hours); "link only" shops have no readable singles online or said no to CardVault, so they just open the shop's search.</p>
      <button className="btn primary" onClick={() => void run()}>{ran ? 'Check again' : `Check ${shops.filter((s) => s.query).length} shops with live stock`}</button>
      <div className="table" style={{ marginTop: 10 }}>
        {shops.map((s) => {
          const st = state[s.id] ?? { s: 'idle' };
          const link = searchLink(s, name);
          return (
            <div key={s.id} className="shop-block">
              <div className="row shop-row">
                <div className="row-main" style={{ cursor: 'default' }}>
                  <span className="row-name">{s.name} <span className="muted small">· {s.city} · {s.miles.toFixed(1)} mi</span></span>
                  <span className="row-sub small">
                    {!s.query && <span className="chip">link only</span>}
                    {!s.query && s.linkReason && <span className="muted">{s.linkReason}</span>}
                    {s.query && st.s === 'idle' && <span className="muted">{s.note ?? 'Live stock · tap Check'}</span>}
                    {st.s === 'loading' && <span className="muted">Checking…</span>}
                    {st.s === 'ok' && (st.listings.length ? <span className="ok">{st.listings.length} listing{st.listings.length === 1 ? '' : 's'} in stock{st.listings.every((l) => l.qty != null) ? ` · ${st.listings.reduce((n, l) => n + (l.qty ?? 0), 0)} copies` : ''}</span> : <span className="muted">Not in stock online</span>)}
                    {st.s === 'ok' && st.at != null && <span className="muted">· checked {agoLabel(st.at)}</span>}
                    {st.s === 'blocked' && <><span className="chip">link only</span><span className="muted">{st.why}{st.at != null ? ` Checked ${agoLabel(st.at)}.` : ''}</span></>}
                  </span>
                </div>
                <a className="btn ghost small" href={link} target="_blank" rel="noreferrer noopener">Search ↗</a>
              </div>
              {st.s === 'ok' && st.listings.slice(0, 12).map((l, i) => (
                <a key={i} className="row listing-row" href={l.url} target="_blank" rel="noreferrer noopener">
                  <div className="row-main">
                    <span className="row-name small">{l.setCode || l.setName || '—'} {l.setCode && codes.has(l.setCode.toUpperCase()) && <span className="chip ok">your printing</span>}</span>
                    <span className="row-sub small">{[l.rarity, l.edition, l.condition, l.location].filter(Boolean).join(' · ')}</span>
                  </div>
                  <span className="mono small">{l.qty != null ? `${l.qty} in stock` : 'in stock'}</span>
                  <span className="price mono">{money(l.price)}</span>
                </a>
              ))}
              {st.s === 'ok' && st.listings.length > 12 && <a className="muted small" href={link} target="_blank" rel="noreferrer noopener">+{st.listings.length - 12} more at {s.name} ↗</a>}
            </div>
          );
        })}
        {!shops.length && <div className="empty">No shops in that radius.</div>}
      </div>
    </section>
  );
}
