import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { getCardInfo, getCardsets, isTcgPrinting, tcgplayerSearchUrl, type CardInfo, type TcgSet } from '../lib/ygo';
import { getShowArt } from '../lib/settings';
import { matchesOwnedPrinting, money } from '../lib/stats';
import { formatAz } from '../lib/format';
import { Rarity } from './ui';

export function CardPage({ name }: { name: string }) {
  const { state, dispatch } = useStore();
  const [load, setLoad] = useState<{ s: 'loading' } | { s: 'ok'; info: CardInfo } | { s: 'none' } | { s: 'err'; msg: string }>({ s: 'loading' });
  const [tcgNames, setTcgNames] = useState<Set<string> | undefined>();
  const showArt = getShowArt();

  useEffect(() => {
    let dead = false;
    setLoad({ s: 'loading' });
    getCardInfo(name).then((info) => { if (!dead) setLoad(info ? { s: 'ok', info } : { s: 'none' }); })
      .catch((e: Error) => { if (!dead) setLoad({ s: 'err', msg: e.message }); });
    getCardsets().then((sets: TcgSet[]) => { if (!dead) setTcgNames(new Set(sets.map((s) => s.name.toLowerCase()))); }).catch(() => undefined);
    return () => { dead = true; };
  }, [name]);

  const ownedHits = useMemo(() => {
    const n = name.toLowerCase();
    return state.data.collections.flatMap((col) => col.cards.filter((c) => c.name.toLowerCase() === n).map((c) => ({ col, card: c })));
  }, [state.data.collections, name]);

  const info = load.s === 'ok' ? load.info : null;
  const printings = useMemo(() => {
    const list = (info?.printings ?? []).filter((p) => isTcgPrinting(p, tcgNames));
    return list.length ? list : (info?.printings ?? []);
  }, [info, tcgNames]);
  const rarities = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of printings) { const r = p.rarity || 'Unknown'; m.set(r, (m.get(r) ?? 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [printings]);

  return (
    <>
      <a className="back" href="#/search">← Search</a>
      <h1 className="title">{name}</h1>
      {load.s === 'loading' && <p className="muted">Looking up card…</p>}
      {load.s === 'none' && <p className="muted">No card text found for this name.</p>}
      {load.s === 'err' && <p className="warn">Couldn't reach the card database: {load.msg}</p>}
      {info && (
        <section className="detail page-detail">
          <div className="art">
            {showArt ? <img src={info.imageUrl} alt={info.name} referrerPolicy="no-referrer" /> : <div className="art-ph">Art hidden</div>}
          </div>
          <div className="info">
            <div className="muted small">{[info.type, info.race, info.attribute, info.level ? `Lv ${info.level}` : '', info.atk != null ? `ATK ${info.atk}` : '', info.def != null ? `DEF ${info.def}` : ''].filter(Boolean).join(' · ')}</div>
            <p className="card-text">{info.desc}</p>
          </div>
        </section>
      )}

      {ownedHits.length > 0 && (
        <section className="panel">
          <h2>In your collection</h2>
          <ul className="plain-list">
            {ownedHits.map(({ col, card }) => (
              <li key={col.id + card.id}>
                <label className="check-label">
                  <button className={`check ${card.owned ? 'on' : ''}`} onClick={() => dispatch({ type: 'toggle', collectionId: col.id, cardId: card.id })} aria-pressed={card.owned}>{card.owned ? '✓' : ''}</button>
                  <a href={`#/c/${col.id}`}>{col.name}</a>
                  <span className="mono muted">{card.number}</span>
                  <Rarity r={card.rarity} />
                  {card.owned ? <span className="ok">owned</span> : <span className="muted">needed</span>}
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>Rarities</h2>
        {load.s === 'ok' && !rarities.length && <p className="muted">No rarity data from the API.</p>}
        <div className="chips" style={{ marginTop: 8 }}>
          {rarities.map(([r, n]) => <span key={r} className="chip"><Rarity r={r} /> × {n}</span>)}
        </div>
      </section>

      <section className="panel">
        <h2>Prices</h2>
        <p className="muted small">via YGOPRODeck, may lag TCGplayer{info ? ` · fetched ${formatAz(info.fetchedAt)}` : ''}</p>
        {info && (
          <div className="kv" style={{ marginTop: 10, maxWidth: 420 }}>
            <div><span>TCGplayer (market, YGOPRODeck)</span><b>{money(info.tcgplayerPrice)}</b></div>
          </div>
        )}
        {info && <p style={{ marginTop: 10 }}><a className="ext-link" href={tcgplayerSearchUrl(info.name)} target="_blank" rel="noreferrer noopener">Search this card on TCGplayer ↗</a></p>}
      </section>

      <section className="panel">
        <h2>Printings / Sets</h2>
        <p className="muted small">TCG printings reported by YGOPRODeck, with each printing's set price.</p>
        <div className="table" style={{ marginTop: 10 }}>
          {printings.map((p, i) => {
            const listed = ownedHits.filter((h) => h.card.number.toUpperCase() === p.setCode.toUpperCase() && h.card.rarity.toLowerCase() === p.rarity.toLowerCase());
            const mine = listed.filter((h) => matchesOwnedPrinting(h.card, p));
            return (
              <div className={`row ${mine.length ? 'owned' : ''}`} key={`${p.setCode}-${p.rarity}-${i}`} style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto auto' }}>
                <div className="row-main" style={{ cursor: 'default' }}>
                  <span className="row-name">{p.setName}</span>
                  <span className="row-sub"><span className="mono">{p.setCode}</span></span>
                </div>
                <Rarity r={p.rarity} />
                <span className="price mono">{money(p.price)}</span>
                <span className="muted small">{mine.length ? 'owned' : listed.length ? 'listed' : ''}</span>
              </div>
            );
          })}
          {load.s === 'ok' && !printings.length && <div className="empty">No set printings returned.</div>}
        </div>
      </section>
    </>
  );
}
