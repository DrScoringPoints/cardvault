import { rowKey } from '../lib/row-identity';
import { useEffect, useMemo, useState } from 'react';
import { useStayInAddBox } from '../lib/stay-in-add-box';
import { useStore } from '../lib/useStore';
import { getCardsets, getCardsInSet, type TcgSet } from '../lib/ygo';
import { money } from '../lib/stats';
import { numberFor } from '../lib/printings';
import { newId } from '../lib/wishlist';
import type { BoxCheck as Box, BoxPull } from '../lib/types';
import { tokensMatchHay } from '../lib/name-search';
import { Empty } from './ui';

const value = (b: Box) => b.pulls.reduce((s, p) => s + (p.price ?? 0), 0);
const best = (b: Box) => b.pulls.reduce<BoxPull | null>((m, p) => ((p.price ?? 0) > (m?.price ?? -1) ? p : m), null);
/** "Box Check": a fun standalone check of pulls vs what a box cost. Not part of worth or cost basis. */
export function BoxCheck() {
  const { state, dispatch } = useStore();
  const history = (state.data.boxChecks ?? []).filter((b) => !b.deleted).sort((a, b) => b.at.localeCompare(a.at));
  const [openId, setOpenId] = useState<string | null>(null);
  const box = history.find((b) => b.id === openId) ?? null;
  const put = (b: Box) => dispatch({ type: 'putBoxCheck', box: { ...b, updatedAt: new Date().toISOString() } });

  // new check: pick set + price
  const [sets, setSets] = useState<TcgSet[]>([]);
  const [setTerm, setSetTerm] = useState('');
  const [setName, setSetName] = useState('');
  const [paid, setPaid] = useState('');
  useEffect(() => { getCardsets().then(setSets).catch(() => undefined); }, []);
  const setHits = useMemo(() => {
    if (!setTerm.trim() || setName) return [];
    return sets.filter((s) => tokensMatchHay(`${s.name} ${s.code}`, setTerm)).slice(0, 8);
  }, [sets, setTerm, setName]);

  // pulls: search within the chosen set
  const [pool, setPool] = useState<BoxPull[]>([]);
  const [poolErr, setPoolErr] = useState('');
  const addBox = useStayInAddBox();
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!box) { setPool([]); return; }
    let dead = false;
    setPoolErr('');
    getCardsInSet(box.setName).then((infos) => {
      if (dead) return;
      const rows: BoxPull[] = [];
      for (const i of infos) for (const p of i.printings) if (p.setName.toLowerCase() === box.setName.toLowerCase()) rows.push({ name: i.name, number: p.setCode, rarity: p.rarity, price: p.price });
      setPool(rows);
    }).catch((e: Error) => { if (!dead) setPoolErr(e.message); });
    return () => { dead = true; };
  }, [box?.setName]); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useMemo(() => {
    if (!q.trim()) return [];
    return pool.filter((p) => tokensMatchHay(`${p.name} ${p.number} ${p.rarity}`, q)).slice(0, 10);
  }, [pool, q]);

  const addToCollection = (b: Box) => {
    let added = 0, already = 0;
    for (const p of b.pulls) {
      const n = p.name.toLowerCase(), code = p.number.toUpperCase();
      let found: { colId: string; cardId: string; rowKey: string; owned: boolean } | null = null;
      for (const col of state.data.collections) {
        const c = col.cards.find((x) => x.name.toLowerCase() === n && (numberFor(x, col).toUpperCase() === code || x.number.toUpperCase() === code));
        if (c) { found = { colId: col.id, cardId: c.id, rowKey: rowKey(c), owned: c.owned }; break; }
      }
      if (!found) continue;
      if (found.owned) { already++; continue; }
      dispatch({ type: 'toggle', collectionId: found.colId, cardId: found.cardId, rowKey: found.rowKey });
      added++;
    }
    const missing = b.pulls.length - added - already;
    dispatch({ type: 'notice', text: `Added ${added} pull${added === 1 ? '' : 's'} to your collection${already ? `, ${already} already owned` : ''}${missing ? `, ${missing} not in any collection (open that set first)` : ''}.` });
  };

  return (
    <>
      <h1 className="title">Box Check</h1>
      <p className="muted small">Just for fun: pick a set, enter what you paid, add your pulls, and see if the box paid off. Prices are TCGplayer market (tcgcsv, the same prices as the rest of the app). This doesn't touch your portfolio unless you add the pulls to your collection.</p>

      {!box && (
        <section className="panel">
          <h2>New check</h2>
          {!setName ? (
            <>
              <input className="input grow" type="search" placeholder="Set, e.g. phantom 25th" value={setTerm} onChange={(e) => setSetTerm(e.target.value)} aria-label="Set" />
              <div className="table">
                {setHits.map((s) => <button key={s.name} className="row row-as-btn" onClick={() => setSetName(s.name)}><div className="row-main"><span className="row-name">{s.name}</span><span className="row-sub mono">{s.code} · {s.count} cards</span></div></button>)}
              </div>
            </>
          ) : (
            <div className="filters">
              <b>{setName}</b> <button className="btn ghost small" onClick={() => setSetName('')}>Change</button>
              <input className="input" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Paid $" value={paid} onChange={(e) => setPaid(e.target.value)} aria-label="Price paid" style={{ maxWidth: 120 }} />
              <button className="btn primary" disabled={!(parseFloat(paid) >= 0)} onClick={() => {
                const id = newId(), ts = new Date().toISOString();
                put({ id, setName, paid: Math.round(parseFloat(paid) * 100) / 100, pulls: [], at: ts, updatedAt: ts });
                setOpenId(id); setSetName(''); setSetTerm(''); setPaid('');
              }}>Start</button>
            </div>
          )}
        </section>
      )}

      {box && (() => {
        const v = value(box), net = v - box.paid, top = best(box);
        return (
          <section className="panel">
            <div className="filters"><button className="btn ghost small" onClick={() => setOpenId(null)}>← All checks</button><h2 style={{ margin: 0 }}>{box.setName}</h2></div>
            <section className="needs-summary">
              <div>Paid <b>{money(box.paid)}</b></div>
              <div>Pulls <b>{money(v)}</b></div>
              <div><b className={net >= 0 ? 'ok' : 'warn'}>{net >= 0 ? `Profit +${money(net)}` : `Loss ${money(net)}`}</b></div>
              {top && <div>Best pull <b>{top.name}</b> <span className="mono small">{money(top.price)}</span></div>}
            </section>
            <input ref={addBox.ref} className="input grow" type="search" placeholder="Add a pull: a few words (name, code, rarity)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Add a pull" />
            {poolErr && <p className="warn small">{poolErr}</p>}
            <div className="table">
              {hits.map((p, i) => (
                <button key={`${p.number}-${p.rarity}-${i}`} className="row row-as-btn" onClick={() => { addBox.stay({ focus: true }); put({ ...box, pulls: [...box.pulls, p] }); }}>
                  <div className="row-main"><span className="row-name">{p.name}</span><span className="row-sub mono">{p.number} · {p.rarity}</span></div>
                  <span className="price mono">{money(p.price)}</span>
                </button>
              ))}
            </div>
            <h3 className="small">Pulls ({box.pulls.length})</h3>
            <div className="table">
              {box.pulls.map((p, i) => (
                <div key={i} className="row"><div className="row-main" style={{ cursor: 'default' }}><span className="row-name">{p.name}</span><span className="row-sub mono">{p.number} · {p.rarity}</span></div>
                  <span className="price mono">{money(p.price)}</span>
                  <button className="btn ghost small" onClick={() => put({ ...box, pulls: box.pulls.filter((_, j) => j !== i) })} aria-label={`Remove ${p.name}`}>Remove</button></div>
              ))}
              {!box.pulls.length && <div className="empty">No pulls yet.</div>}
            </div>
            <div className="filters" style={{ marginTop: 8 }}>
              <button className="btn" disabled={!box.pulls.length} onClick={() => addToCollection(box)}>Add pulls to my collection</button>
              <button className="btn ghost small" onClick={() => { if (confirm('Delete this box check?')) { put({ ...box, deleted: true }); setOpenId(null); } }}>Delete check</button>
            </div>
            {state.notice && <p className="muted small" role="status">{state.notice}</p>}
          </section>
        );
      })()}

      {!box && (
        <section className="group">
          <h2>Past checks</h2>
          {!history.length && <Empty>No box checks yet.</Empty>}
          <div className="table">
            {history.slice(0, 30).map((b) => {
              const net = value(b) - b.paid;
              return (
                <button key={b.id} className="row row-as-btn" onClick={() => setOpenId(b.id)}>
                  <div className="row-main"><span className="row-name">{b.setName}</span><span className="row-sub">{new Date(b.at).toLocaleDateString()} · paid {money(b.paid)} · {b.pulls.length} pulls</span></div>
                  <span className={`price mono ${net >= 0 ? 'ok' : 'warn'}`}>{net >= 0 ? '+' : ''}{money(net)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}
