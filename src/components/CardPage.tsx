import { rowKey } from '../lib/row-identity';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { getCardInfo, getCardsets, isTcgPrinting, tcgplayerSearchUrl, type CardInfo, type TcgSet } from '../lib/ygo';
import { getShowArt } from '../lib/settings';
import { money } from '../lib/stats';
import { formatAz } from '../lib/format';
import { OwnedMeta, Rarity } from './ui';
import { AddToWishlist } from './Wishlist';
import { LocalShops } from './LocalShops';
import { numberFor, rarityFor } from '../lib/printings';
import { shortDate } from '../lib/format';

/** yyyy-mm-dd in the device's zone, for a date input. */
function localDateInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
import { printingSetLabel } from '../lib/reprint-editions';
import { formatPrintingPrices, isLimitedEditionPrinting } from '../lib/limited-edition';
import { canMarkPrintingOn, markIdForPrinting, ownedEditionOf, ownedPrintingOf, printingOn, rowOwnsPrinting, sortByPriceAsc, usesNamePrintings, usesSetRarityChoice, ygoPrintingId } from '../lib/printings';
import type { Card, CardPrinting, Collection } from '../lib/types';

/** Mark this collection's row as printing p. Plain set rows store setCode|rarity and that printing, so its price follows. */
function markActionFor(col: Collection, card: Card, p: { id?: string; setName: string; setCode: string; rarity: string; price: number | null; price1st?: number | null; priceLe?: number | null }) {
  if (usesSetRarityChoice(col)) {
    const id = ygoPrintingId(p.setCode, p.rarity);
    const printing: CardPrinting = { id, label: p.setName, number: p.setCode, rarity: p.rarity, price: p.price, price1st: p.price1st ?? null, priceLe: p.priceLe ?? null };
    return { type: 'setOwnedPrinting' as const, collectionId: col.id, cardId: card.id, rowKey: rowKey(card), printingId: id, printing };
  }
  return { type: 'setOwnedPrinting' as const, collectionId: col.id, cardId: card.id, rowKey: rowKey(card), printingId: markIdForPrinting(col, p)! };
}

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
                  <button className={`check ${card.owned ? 'on' : ''}`} onClick={() => dispatch({ type: 'toggle', collectionId: col.id, cardId: card.id, rowKey: rowKey(card) })} aria-pressed={card.owned}>{card.owned ? '✓' : ''}</button>
                  <a href={`#/c/${col.id}`}>{col.name}</a>
                  {usesNamePrintings(col) ? (
                    card.owned && ownedPrintingOf(card, col)
                      ? <span className="muted small">{(() => { const p = printingOn(card, ownedPrintingOf(card, col)); return p ? `${printingSetLabel(p.label, p.number)} · ${p.number} · ${p.rarity}` : 'Printing marked'; })()}</span>
                      : <span className="muted small">{card.owned ? 'Printing optional' : 'needed'}</span>
                  ) : (
                    <>
                      <span className="mono muted">{card.owned ? numberFor(card, col) : card.number}</span>
                      {card.owned && printingOn(card, ownedPrintingOf(card, col)) && <span className="muted small">{printingOn(card, ownedPrintingOf(card, col))!.label}</span>}
                      {card.owned && card.ownedEdition === '1st' && <span className="muted small">1st Ed</span>}{card.owned && card.ownedEdition === 'le' && <span className="muted small">Limited Edition</span>}
                      <Rarity r={card.owned ? rarityFor(card, col) : card.rarity} />
                      {card.owned ? <span className="ok">owned</span> : <span className="muted">needed</span>}
                    </>
                  )}
                </label>
                {card.owned && (
                  <div className="owned-detail">
                    <OwnedMeta it={{ card, col, idx: 0 }} />
                    <label className="small">Paid $<input className="input tiny" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={card.paid ?? ''} placeholder="optional" aria-label={`Price paid per copy for ${card.name}`}
                      onBlur={(e) => { const v = e.target.value.trim(); const n = v === '' ? null : parseFloat(v); if ((n ?? null) !== (card.paid ?? null) && (n == null || n >= 0)) dispatch({ type: 'setCardMeta', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), paid: n }); }} /></label>
                    <span className="muted small">basis {money(card.basis)}{card.paid == null ? ' (market when added)' : ''}</span>
                    <span className="small">{card.addedAt ? `Added ${shortDate(card.addedAt)}` : 'Added date not set yet'}</span>
                    <label className="small">Edit date <input className="input tiny" type="date" aria-label={`Date added for ${card.name}`} defaultValue={card.addedAt ? localDateInput(card.addedAt) : ''} key={card.addedAt ?? ''}
                      onChange={(e) => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) dispatch({ type: 'setAddedAt', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), addedAt: new Date(`${v}T12:00:00`).toISOString() }); }} /></label>
                  </div>
                )}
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
        <p className="muted small">Card-level price via YGOPRODeck, may lag TCGplayer{info ? ` · fetched ${formatAz(info.fetchedAt)}` : ''}. Printing rows below use the tcgcsv prices the rest of the app uses.</p>
        {info && (
          <div className="kv" style={{ marginTop: 10, maxWidth: 420 }}>
            <div><span>TCGplayer (market, YGOPRODeck)</span><b>{money(info.tcgplayerPrice)}</b></div>
          </div>
        )}
        {info && <p style={{ marginTop: 10 }}><a className="ext-link" href={tcgplayerSearchUrl(info.name)} target="_blank" rel="noreferrer noopener">Search this card on TCGplayer ↗</a></p>}
      </section>

      <section className="panel">
        <h2>Wishlist</h2>
        <AddToWishlist name={name} printings={printings.map((p) => ({ setCode: p.setCode, rarity: p.rarity, price: p.price }))} />
      </section>

      <LocalShops key={info?.name ?? name} name={info?.name ?? name} myCodes={ownedHits.map((h) => numberFor(h.card, h.col)).filter(Boolean)} />

      <section className="panel">
        <h2>Printings / Sets</h2>
        <p className="muted small">TCG printings, cheapest first. Each row shows the Unlimited TCGplayer price and, where tcgcsv lists one, the 1st Edition or Limited Edition price. Limited Edition tin and promo printings are labeled Limited Edition — there is no 1st Edition to mark. Printings with no Unlimited price sit at the bottom and are left out of the low end of the cost-to-complete range; the high end includes 1st Edition where priced.</p>
        <div className="table" style={{ marginTop: 10 }}>
          {sortByPriceAsc(printings).map((p, i) => {
            const mine = ownedHits.filter((h) => rowOwnsPrinting(h.col, h.card, p));
            const markable = ownedHits.filter((h) => !rowOwnsPrinting(h.col, h.card, p) && canMarkPrintingOn(h.col, h.card, p));
            return (
              <div className={`row ${mine.length ? 'owned' : ''}`} key={`${p.setCode}-${p.rarity}-${i}`} style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto auto' }}>
                <div className="row-main" style={{ cursor: 'default' }}>
                  <span className="row-name">{printingSetLabel(p.setName, p.setCode)}</span>
                  <span className="row-sub"><span className="mono">{p.setCode}</span></span>
                </div>
                <Rarity r={p.rarity} />
                <span className="price mono">{formatPrintingPrices(p, money)}</span>
                <span className="printing-mark">
                  {mine.length ? (
                    <>
                      <span className="ok">owned</span>
                      {mine.map((h) => (
                        isLimitedEditionPrinting({ setName: p.setName, setCode: p.setCode, number: p.setCode, price1st: p.price1st, priceLe: p.priceLe }) || ownedEditionOf(h.card) === 'le' ? (
                          <span key={h.col.id + '-ed'} className="chip-print on" title="Limited Edition">Limited Edition</span>
                        ) : (
                          <button
                            key={h.col.id + '-ed'}
                            type="button"
                            className={`chip-print ${ownedEditionOf(h.card) === '1st' ? 'on' : ''}`}
                            aria-pressed={ownedEditionOf(h.card) === '1st'}
                            onClick={() => dispatch({ type: 'setOwnedEdition', collectionId: h.col.id, cardId: h.card.id, rowKey: rowKey(h.card), edition: ownedEditionOf(h.card) === '1st' ? 'unl' : '1st' })}
                          >1st Ed</button>
                        )
                      ))}
                    </>
                  ) : markable.map((h) => (
                    <button
                      key={h.col.id}
                      type="button"
                      className="btn ghost small"
                      onClick={() => dispatch(markActionFor(h.col, h.card, p))}
                    >{markable.length === 1 ? 'I have this' : `I have this in ${h.col.name}`}</button>
                  ))}
                </span>
              </div>
            );
          })}
          {load.s === 'ok' && !printings.length && <div className="empty">No set printings returned.</div>}
        </div>
      </section>
    </>
  );
}
