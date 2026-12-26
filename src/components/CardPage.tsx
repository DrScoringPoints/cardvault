import { rowKey } from '../lib/row-identity';
import { isStuckMultiRarity } from '../lib/extra-owned';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/useStore';
import { attachSetCards, cardsFromSetInfo } from '../lib/catalog';
import { go } from '../lib/useHash';
import { nativeScan, requestReopenCamera, scanToast } from '../lib/scan-flow';
import { ExtraOwnedList } from './ExtraOwnedList';
import { matchSets } from '../lib/set-search';
import { setListNeedsReload } from '../lib/stats';
import { printingsForScan, sameScanCode } from '../lib/set-code-scan';
import { getCardsInSet, getCardInfo, getCardsets, isTcgPrinting, type CardInfo, type Printing, type TcgSet } from '../lib/ygo';
import { getShowArt } from '../lib/settings';
import { money } from '../lib/stats';
import { formatAz } from '../lib/format';
import { OwnedMeta, Rarity, SetRarityChips } from './ui';
import { AddToWishlist } from './Wishlist';
import { AllPrintingsPanel } from './AllPrintingsPanel';
import { AltArtStrip } from './AltArtStrip';
import { CardLightbox } from './CardLightbox';
import { SelectedPrintingControls } from './SelectedPrintingControls';
import { findPrintingHomes, markDestinationName, markOwnedActions } from '../lib/printing-homes';
import { artUrl, cardStatChips, rowKeyOf } from '../lib/card-page-view';
import { extendedArtImageUrl, extendedArtworkForPrinting, extendedArtworksFor } from '../lib/extended-art';
import { blggScanProduct, extraArtworksFor, officialCardName, replicaReplacement, tcgScanUrl } from '../lib/blgg-art';
import { mergeAllPrintings } from '../lib/all-printings';
import type { AllPrintingRow } from '../lib/all-printings';
import { LocalShops } from './LocalShops';
import { numberFor, rarityFor } from '../lib/printings';
import { shortDate } from '../lib/format';

/** yyyy-mm-dd in the device's zone, for a date input. */
function localDateInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
import type { Card, CardPrinting, Collection } from '../lib/types';
import { printingSetLabel } from '../lib/reprint-editions';
import { formatPrintingPrices, isLimitedEditionPrinting } from '../lib/limited-edition';
import { canMarkPrintingOn, markActionFor, ownedEditionOf, ownedPrintingOf, printingOn, rowOwnsPrinting, sortByPriceAsc, usesNamePrintings, usesSetRarityChoice, ygoPrintingId } from '../lib/printings';

/** Condition, copies, price paid and date added for an owned row. Shared by "In your collection" and the scanned-printing panel. */
function OwnedDetail({ col, card }: { col: Collection; card: Card }) {
  const { dispatch } = useStore();
  return (
    <div className="owned-detail">
      <OwnedMeta it={{ card, col, idx: 0 }} />
      <label className="small">Paid $<input className="input tiny" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={card.paid ?? ''} placeholder="optional" aria-label={`Price paid per copy for ${card.name}`}
        onBlur={(e) => { const v = e.target.value.trim(); const n = v === '' ? null : parseFloat(v); if ((n ?? null) !== (card.paid ?? null) && (n == null || n >= 0)) dispatch({ type: 'setCardMeta', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), paid: n }); }} /></label>
      <span className="muted small">basis {money(card.basis)}{card.paid == null ? ' (market when added)' : ''}</span>
      <span className="small">{card.addedAt ? `Added ${shortDate(card.addedAt)}` : 'Added date not set yet'}</span>
      <label className="small">Edit date <input className="input tiny" type="date" aria-label={`Date added for ${card.name}`} defaultValue={card.addedAt ? localDateInput(card.addedAt) : ''} key={card.addedAt ?? ''}
        onChange={(e) => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) dispatch({ type: 'setAddedAt', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), addedAt: new Date(`${v}T12:00:00`).toISOString() }); }} /></label>
    </div>
  );
}

/** Rarity chips for a plain set row (one per rarity this set code exists in, from the row's list and this page's printings), so the right one can be tapped here. */
type PickHook = (col: Collection, card: Card, p: CardPrinting) => void;
function RarityPick({ col, card, printings, onPickRarity }: { col: Collection; card: Card; printings: Printing[]; onPickRarity?: PickHook }) {
  const { dispatch } = useStore();
  if (!usesSetRarityChoice(col)) return null;
  const extra: CardPrinting[] = printingsForScan(printings, card.number).map((p) => ({ id: ygoPrintingId(p.setCode, p.rarity), label: p.setName, number: p.setCode, rarity: p.rarity, price: p.price, price1st: p.price1st ?? null, priceLe: p.priceLe ?? null }));
  return <SetRarityChips it={{ card, col, idx: 0 }} extra={extra} onPick={(it, p) => { onPickRarity?.(it.col, it.card, p); dispatch({ type: 'setOwnedPrinting', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card), printingId: p.id, printing: p, addRarity: true }); }} />;
}

type OwnedHit = { col: Collection; card: Card };

/** One printing of the card: set, rarity, price, and "I have this" (or owned + 1st Ed) for each collection that can take it. */
function PrintingRow({ p, ownedHits, onMarked }: { p: Printing; ownedHits: OwnedHit[]; onMarked?: (col: Collection, card: Card, p: Printing) => void }) {
  const { dispatch } = useStore();
  const mine = ownedHits.filter((h) => rowOwnsPrinting(h.col, h.card, p));
  const markable = ownedHits.filter((h) => !rowOwnsPrinting(h.col, h.card, p) && canMarkPrintingOn(h.col, h.card, p));
  return (
    <div className={`row ${mine.length ? 'owned' : ''}`} style={{ gridTemplateColumns: 'minmax(0,1fr) auto auto auto' }} data-stuck={mine.some((h) => isStuckMultiRarity(h.col, h.card)) ? 'true' : undefined}>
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
                          {/* vc65: a row stuck owning 2+ rarities can keep just this one. */}
                          {mine.filter((h) => isStuckMultiRarity(h.col, h.card)).map((h) => (
                            <button
                              key={h.col.id + '-only'}
                              type="button"
                              className="btn ghost small keep-only-btn"
                              aria-label={'Keep only ' + p.rarity + ' of ' + h.card.name}
                              onClick={() => {
                                dispatch({ type: 'setOwnedPrinting', collectionId: h.col.id, cardId: h.card.id, rowKey: rowKey(h.card), printingId: ygoPrintingId(p.setCode, p.rarity), printing: { id: ygoPrintingId(p.setCode, p.rarity), label: p.setName, number: p.setCode, rarity: p.rarity, price: p.price }, addRarity: true });
                                scanToast.set({ text: h.card.name + '\nKept only ' + p.rarity, undo: () => dispatch({ type: 'restoreCard', collectionId: h.col.id, cardId: h.card.id, rowKey: rowKey(h.card), card: h.card }) });
                              }}
                            >Keep only this one</button>
                          ))}
                        </>
                      ) : markable.map((h) => (
                        <button
                          key={h.col.id}
                          type="button"
                          className="btn ghost small"
                          onClick={() => dispatch(markActionFor(h.col, h.card, p))}
                          onClickCapture={() => onMarked?.(h.col, h.card, p)}
                      >{markable.length === 1 ? 'I have this' : `I have this in ${h.col.name}`}</button>
                      ))}
                    </span>
                  </div>
  );
}

/** A card opened from the scanner: the scanned set code's printings (every rarity) with the same marking controls as below, so nothing needs a scroll. */
function ScanPanel({ code, printings, ownedHits, ready, name }: { code: string; printings: Printing[]; ownedHits: OwnedHit[]; ready: boolean; name: string }) {
  const { state, dispatch } = useStore();
  const ref = useRef<HTMLElement>(null);
  const scanned = printingsForScan(printings, code);
  const mine = ownedHits.filter((h) => scanned.some((p) => rowOwnsPrinting(h.col, h.card, p)));
  const canMark = ownedHits.some((h) => scanned.some((p) => canMarkPrintingOn(h.col, h.card, p)));
  const [stay, setStay] = useState(false);
  const backToScanner = () => { go('/'); requestReopenCamera(); };
  /** A rarity was just marked from the scan panel: confirm with Undo, and go back to the camera unless he chose to stay. */
  const onMarked = (col: Collection, card: Card, p: Printing) => {
    const before = card;
    const key = rowKey(card);
    if (rowOwnsPrinting(col, card, p)) {
      dispatch({ type: 'extraRarity', collectionId: col.id, cardId: card.id, rowKey: key, printingId: ygoPrintingId(p.setCode, p.rarity), op: 'copy' });
    }
    const was = rowOwnsPrinting(col, card, p);
    // vc65: picking another rarity of a row that was already owned switches it; say so.
    const switched = !was && usesSetRarityChoice(col) && (card.owned || (card.extraOwned ?? []).some((e) => !e.deleted));
    scanToast.set({
      text: switched ? `${card.name}\nSwitched to ${p.rarity}` : `${was ? 'Added a copy of' : 'Added'} ${card.name} ${p.setCode} ${p.rarity}`,
      undo: () => dispatch({ type: 'restoreCard', collectionId: col.id, cardId: before.id, rowKey: key, card: before }),
    });
    if (!stay && nativeScan()) backToScanner();
  };

  // The set's card list may not be loaded yet (the set was never opened): load it like opening the collection does.
  const home = matchSets(code, state.data.collections).find((h) => h.via !== 'contained');
  const homeCol = home && state.data.collections.find((c) => c.id === home.id);
  const needsList = !!homeCol && setListNeedsReload(homeCol);
  useEffect(() => {
    if (!homeCol || !needsList) return;
    let dead = false;
    getCardsInSet(homeCol.name).then((infos) => {
      if (dead || !infos.length) return;
      dispatch({ type: 'setCards', collectionId: homeCol.id, cards: attachSetCards(homeCol, cardsFromSetInfo(infos, homeCol.name, homeCol.setCode ?? '', homeCol.id)).cards });
    }).catch(() => undefined);
    return () => { dead = true; };
  }, [homeCol?.id, needsList]);
  useEffect(() => { if (ready) ref.current?.scrollIntoView({ block: 'start' }); }, [ready, code]);

  return (
    <section className="panel scan-panel" ref={ref}>
      <h2>Scanned <span className="mono">{code}</span></h2>
      {!ready ? <p className="muted small">Looking up card…</p> : (
        <>
          {scanned.length === 0 && <p className="muted small">This card's printing list has no {code}; every printing is listed further down.</p>}
          {scanned.length > 0 && <p className="muted small">{scanned.length > 1 ? 'Pick the rarity you have.' : 'Mark the one you have.'} Condition, copies and the rest appear once it is marked.</p>}
          {nativeScan() && (
            <div className="scan-mode">
              <label className="check-label small"><input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} /> Stay on this card after marking (to set condition, copies…)</label>
              <button type="button" className="btn ghost small" onClick={backToScanner}>Back to scanner</button>
            </div>
          )}
          <div className="table">
            {scanned.map((p, i) => <PrintingRow key={`${p.setCode}-${p.rarity}-${i}`} p={p} ownedHits={ownedHits} onMarked={onMarked} />)}
          </div>
          {mine.map(({ col, card }) => (
            <div key={col.id + card.id} className="scan-owned">
              <label className="check-label">
                <button className="check on" onClick={() => dispatch({ type: 'toggle', collectionId: col.id, cardId: card.id, rowKey: rowKey(card) })} aria-pressed aria-label={`Unmark ${card.name} in ${col.name}`}>✓</button>
                <a href={`#/c/${col.id}`}>{col.name}</a>
                <span className="mono muted">{numberFor(card, col)}</span>
              </label>
              <RarityPick col={col} card={card} printings={printings} onPickRarity={(c, cd, p) => onMarked(c, cd, { setName: p.label, setCode: p.number, rarity: p.rarity, price: p.price })} />
              <OwnedDetail col={col} card={card} />
              <ExtraOwnedList col={col} card={card} />
            </div>
          ))}
          {scanned.length > 0 && !canMark && !mine.length && (
            needsList ? <p className="warn small">{`Loading ${homeCol?.name} so this card can be marked…`}</p> : (
              <div className="scan-add-new">
                <p className="muted small">Not in your collection yet. Mark it and it goes in {markDestinationName(state.data.collections, name, { setCode: scanned[0]?.setCode ?? code, setName: scanned[0]?.setName ?? '', rarity: scanned[0]?.rarity ?? '', price: scanned[0]?.price ?? null })}.</p>
                {scanned.map((p) => (
                  <button key={p.setCode + p.rarity} type="button" className="btn small" onClick={() => {
                    for (const a of markOwnedActions(state.data.collections, name, { setCode: p.setCode, setName: p.setName, rarity: p.rarity, price: p.price })) dispatch(a as never);
                  }}>✓ I have this {p.setCode} {p.rarity}</button>
                ))}
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}

export function CardPage({ name, scan = '', code = '', rarity = '' }: { name: string; scan?: string; code?: string; rarity?: string }) {
  const { state, dispatch } = useStore();
  const [load, setLoad] = useState<{ s: 'loading' } | { s: 'ok'; info: CardInfo } | { s: 'none' } | { s: 'err'; msg: string }>({ s: 'loading' });
  const [tcgNames, setTcgNames] = useState<Set<string> | undefined>();
  const showArt = getShowArt();
  const [heroArt, setHeroArt] = useState(0);
  const [heroPrinting, setHeroPrinting] = useState<AllPrintingRow | null>(null);
  const [lightbox, setLightbox] = useState(false);
  // vc57: Extended Art scans that failed to load fall back to the normal YGOPRODeck artwork.
  const [failedExt, setFailedExt] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    let dead = false;
    setLoad({ s: 'loading' });
    setLightbox(false); // vc55: the page is keyed by card, and clearing the hero here wiped the auto-selected printing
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
  // vc57: every printing of this card (same list as All Printings), used to find its Extended Art scans.
  const cardPrintings = useMemo(
    () => mergeAllPrintings(info?.name ?? name, info?.printings ?? [], state.data.collections, ''),
    [info, name, state.data.collections],
  );
  const extArts = useMemo(() => extendedArtworksFor(cardPrintings, info?.name ?? name), [cardPrintings, info, name]);
  // vc56 (Beat nit): the hero chip's ★ Owned follows live collection state, like the selected-printing panel.
  const heroOwned = !!heroPrinting && findPrintingHomes(state.data.collections, info?.name ?? name, heroPrinting).some((h) => h.owned);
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
    <div className="card-page">
      <button type="button" className="back card-page-back" onClick={() => { if (window.history.length > 1) window.history.back(); else go('/'); }}>← Back</button>
      <h1 className="title">{officialCardName(info?.name ?? name)}</h1>
      {scan && <ScanPanel code={scan} printings={printings} ownedHits={ownedHits} ready={load.s === 'ok'} name={name} />}
      {load.s === 'loading' && !scan && <p className="muted">Looking up card…</p>}
      {load.s === 'none' && <p className="muted">No card text found for this name.</p>}
      {load.s === 'err' && <p className="warn">Couldn't reach the card database: {load.msg}</p>}
      {info && (() => {
        const ids = info.imageIds?.length ? info.imageIds : [info.id];
        const art = Math.max(0, Math.min(heroArt, ids.length - 1));
        const repl = replicaReplacement(ids[art]);
        const ygoSrc = art > 0 || heroPrinting ? artUrl(ids[art]) : info.imageUrl;
        // vc62: a replica replacement that fails to load (TCGplayer CDN offline/blocked) falls back to the original YGOPRODeck image.
        const replShown = !!repl && !failedExt.has(repl);
        const normalSrc = replShown ? tcgScanUrl(repl!) : ygoSrc;
        // vc57: an Extended Art printing (or its Artworks thumbnail) shows the real extended-art scan inline.
        const extHero = heroPrinting
          ? extendedArtworkForPrinting(extArts, heroPrinting.setCode, heroPrinting.rarity)
          : heroArt < 0 && -heroArt - 1 < extArts.length ? extArts[-heroArt - 1] ?? null : null;
        const extShown = !!extHero && !failedExt.has(extHero.productId);
        const blggExtras = extraArtworksFor(info.name);
        const blggPick = !heroPrinting && heroArt < 0 ? blggExtras[-heroArt - 1 - extArts.length] ?? null : null;
        const blggPrint = heroPrinting ? blggScanProduct(heroPrinting.setCode, heroPrinting.rarity) : null;
        const scanHero = blggPrint ?? blggPick?.productId ?? null;
        const heroSrc = scanHero && !failedExt.has(scanHero) ? tcgScanUrl(scanHero) : extShown ? extendedArtImageUrl(extHero!.productId) : normalSrc;
        const extPick = extHero ? -(extArts.indexOf(extHero) + 1) : null;
        const onHeroError = () => { const bad = scanHero && !failedExt.has(scanHero) ? scanHero : extShown ? extHero!.productId : replShown ? repl : null; if (bad) setFailedExt((prev) => new Set(prev).add(bad)); };
        return (
          <>
            <section className="detail page-detail card-page-hero">
              <div className="art">
                {showArt ? (
                  <button type="button" className="card-hero-zoom" onClick={() => setLightbox(true)} aria-label={`View ${info.name} full screen`} title="Tap for full screen">
                    <img src={heroSrc} alt={info.name} referrerPolicy="no-referrer" data-art={extShown ? 'ext' : art} data-ext-art={extShown ? extHero!.productId : undefined} onError={onHeroError} />
                    <span className="card-hero-zoom-hint" aria-hidden="true">⛶</span>
                  </button>
                ) : <div className="art-ph">Art hidden</div>}
              </div>
              <div className="info">
                <div className="muted small">{info.type}</div>
                <div className="card-stats" aria-label="Card stats">
                  {cardStatChips(info).map((c) => <span key={c.label} className="card-stat"><small>{c.label}</small><b>{c.value}</b></span>)}
                </div>
                {heroPrinting && (
                  <div className="card-hero-printing" aria-label="Selected printing">
                    <span className="mono card-hero-printing-code">{heroPrinting.setCode}</span>
                    <span className="card-hero-printing-set">{heroPrinting.setName}</span>
                    <span className="card-hero-printing-rarity">{heroPrinting.rarity}</span>
                    <b className="mono card-hero-printing-price">{heroPrinting.price == null ? '—' : money(heroPrinting.price)}</b>
                    {heroOwned && <span className="ok small">★ Owned</span>}
                  </div>
                )}
                <p className="card-text">{info.desc}</p>
              </div>
            </section>
            <AltArtStrip
              info={info}
              showArt={showArt}
              pick={heroPrinting && blggScanProduct(heroPrinting.setCode, heroPrinting.rarity) && extraArtworksFor(info.name).length ? -(extArts.length + 1) : extShown && extPick != null ? extPick : heroArt < 0 ? heroArt : art}
              onPick={(i) => { setHeroArt(i); setHeroPrinting(null); }}
              extended={extArts}
              extra={extraArtworksFor(info.name)}
              onPickExtra={(k) => { setHeroArt(-(extArts.length + k + 1)); setHeroPrinting(null); }}
              onPickExtended={(k) => {
                const a = extArts[k];
                if (!a) return;
                const ck = (c: string) => c.trim().toUpperCase().replace(/-EN(?=\d)/, '-');
                const same = cardPrintings.filter((r) => ck(r.setCode) === ck(a.code) && extendedArtworkForPrinting(extArts, r.setCode, r.rarity));
                const row = same.find((r) => /extended art/i.test(r.rarity)) ?? same.find((r) => /ultra/i.test(r.rarity)) ?? same[0] ?? null;
                setHeroArt(-(k + 1));
                setHeroPrinting(row);
              }}
            />
            {lightbox && showArt && <CardLightbox src={heroSrc} alt={info.name} caption={heroPrinting ? `${heroPrinting.setCode} · ${heroPrinting.rarity}` : undefined} onClose={() => setLightbox(false)} />}
          </>
        );
      })()}

      {heroPrinting && <SelectedPrintingControls name={info?.name ?? name} row={heroPrinting} />}

      <AllPrintingsPanel name={name} currentCode={scan || code} info={info} selectedKey={heroPrinting ? rowKeyOf(heroPrinting) : ''} onSelect={(row, ai) => { setHeroPrinting(row); setHeroArt(ai); }} autoSelectCode={code} autoSelectRarity={rarity} selectedRow={heroPrinting} />

      {ownedHits.length > 0 && (
        <section className="panel">
          <h2>In your collection</h2>
          <ul className="plain-list">
            {ownedHits.map(({ col, card }) => (
              <li key={col.id + card.id} className={scan && sameScanCode(numberFor(card, col), scan) ? 'scan-hit' : undefined}>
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
                <RarityPick col={col} card={card} printings={printings} />
                {card.owned && <OwnedDetail col={col} card={card} />}
                <ExtraOwnedList col={col} card={card} />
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
        <p className="muted small">Card-level market price via YGOPRODeck{info ? ` · fetched ${formatAz(info.fetchedAt)}` : ''}.</p>
        {info && (
          <div className="kv" style={{ marginTop: 10, maxWidth: 420 }}>
            <div><span>Market price (YGOPRODeck)</span><b>{money(info.tcgplayerPrice)}</b></div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Wishlist</h2>
        <AddToWishlist name={name} printings={printings.map((p) => ({ setCode: p.setCode, rarity: p.rarity, price: p.price }))} />
      </section>

      <LocalShops key={info?.name ?? name} name={info?.name ?? name} myCodes={ownedHits.map((h) => numberFor(h.card, h.col)).filter(Boolean)} />

      <section className="panel">
        <h2>Printings / Sets</h2>
        <p className="muted small">Printings, cheapest first. Each row shows the Unlimited market price and, where tcgcsv lists one, the 1st Edition or Limited Edition price. Limited Edition tin and promo printings are labeled Limited Edition — there is no 1st Edition to mark. Printings with no Unlimited price sit at the bottom and are left out of the low end of the cost-to-complete range; the high end includes 1st Edition where priced.</p>
        <div className="table" style={{ marginTop: 10 }}>
          {sortByPriceAsc(printings).map((p, i) => <PrintingRow key={`${p.setCode}-${p.rarity}-${i}`} p={p} ownedHits={ownedHits} />)}
          {load.s === 'ok' && !printings.length && <div className="empty">No set printings returned.</div>}
        </div>
      </section>
    </div>
  );
}
