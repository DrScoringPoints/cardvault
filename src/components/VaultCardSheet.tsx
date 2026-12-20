import { useEffect, useMemo, useState } from 'react';
import type { Item } from '../lib/filter';
import { useStore } from '../lib/useStore';
import { rowKey } from '../lib/row-identity';
import { isPersonalBinder } from '../lib/binders';
import {
  formatBinderCardPrice,
  formatCardPrice,
  numberFor,
  ownedEditionOf,
  ownedPrintingOf,
  rarityFor,
  usesNamePrintings,
  usesSetRarityChoice,
  ygoPrintingId,
} from '../lib/printings';
import { formatPrintingPrices, isLimitedEditionPrinting, isLimitedEditionProduct } from '../lib/limited-edition';
import { money } from '../lib/stats';
import { shortDate } from '../lib/format';
import { getCardInfo, type CardInfo } from '../lib/ygo';
import { printingsForScan } from '../lib/set-code-scan';
import { getCachedCardId, resolveCardArtId } from '../lib/card-art';
import { ygoFullImageUrl } from '../lib/vault-icons';
import { go } from '../lib/useHash';
import { OwnedMeta, Rarity, SetRarityChips } from './ui';
import { PrintingPicker } from './PrintingPicker';
import { ExtraOwnedList } from './ExtraOwnedList';
import { AllPrintingsPanel } from './AllPrintingsPanel';
import type { CardPrinting } from '../lib/types';

function localDateInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function VaultCardSheet({
  item,
  onClose,
  onRemove,
}: {
  item: Item;
  onClose: () => void;
  onRemove?: (it: Item) => void;
}) {
  const { state, dispatch } = useStore();
  // Always read the live card from store so toggles/rarity edits update immediately!
  const liveCol = state.data.collections.find((c) => c.id === item.col.id) ?? item.col;
  const liveCard = liveCol.cards.find((c) => c.id === item.card.id || rowKey(c) === rowKey(item.card)) ?? item.card;
  const liveItem: Item = useMemo(() => ({ col: liveCol, card: liveCard, idx: item.idx }), [liveCol, liveCard, item.idx]);

  const [artId, setArtId] = useState<number | null>(() => getCachedCardId(liveCard.name));
  const [info, setInfo] = useState<CardInfo | null>(null);
  const [pickingNamePrinting, setPickingNamePrinting] = useState(false);

  useEffect(() => {
    let dead = false;
    setArtId(getCachedCardId(liveCard.name));
    void resolveCardArtId(liveCard.name).then((id) => { if (!dead && id) setArtId(id); });
    void getCardInfo(liveCard.name).then((ci) => { if (!dead) setInfo(ci); }).catch(() => undefined);
    return () => { dead = true; };
  }, [liveCard.name]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const personal = isPersonalBinder(liveCol);
  const priceText = personal ? formatBinderCardPrice(liveCard, liveCol) : formatCardPrice(liveCard, liveCol);
  const setNum = numberFor(liveCard, liveCol);
  const rarityText = rarityFor(liveCard, liveCol);
  const activePrintingId = ownedPrintingOf(liveCard);
  const activeEdition = ownedEditionOf(liveCard);

  const extraScanPrintings: CardPrinting[] = useMemo(() => {
    if (!info?.printings?.length || !liveCard.number) return [];
    return printingsForScan(info.printings, liveCard.number).map((p) => ({
      id: ygoPrintingId(p.setCode, p.rarity),
      label: p.setName,
      number: p.setCode,
      rarity: p.rarity,
      price: p.price,
      price1st: p.price1st ?? null,
      priceLe: p.priceLe ?? null,
    }));
  }, [info, liveCard.number]);

  const allRarities = useMemo(() => {
    const map = new Map<string, CardPrinting>();
    for (const p of liveCard.printings ?? []) map.set(p.id.toLowerCase(), p);
    for (const p of extraScanPrintings) {
      if (!map.has(p.id.toLowerCase())) map.set(p.id.toLowerCase(), p);
    }
    return [...map.values()];
  }, [liveCard.printings, extraScanPrintings]);
  const activePrintingObj = allRarities.find((p) => p.id.toLowerCase() === (activePrintingId ?? '').toLowerCase());
  const leOnly = isLimitedEditionProduct(liveCol.name, setNum) || (activePrintingObj ? isLimitedEditionPrinting({ setName: activePrintingObj.label, setCode: activePrintingObj.number, number: activePrintingObj.number, price1st: activePrintingObj.price1st, priceLe: activePrintingObj.priceLe }) : false);

  const setOwned = (wantOwned: boolean) => {
    if (Boolean(liveCard.owned) === wantOwned) return;
    dispatch({ type: 'toggle', collectionId: liveCol.id, cardId: liveCard.id, rowKey: rowKey(liveCard) });
  };

  return (
    <div className="vault-sheet-backdrop" role="dialog" aria-modal="true" aria-label={liveCard.name} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="vault-sheet">
        <div className="vault-sheet-head">
          <div className="vault-sheet-art-wrap">
            {artId ? (
              <img src={ygoFullImageUrl(artId)} alt={liveCard.name} className={`vault-sheet-art ${liveCard.owned ? 'is-owned' : 'is-unowned'}`} />
            ) : (
              <div className="vault-sheet-art-placeholder">
                <span className="mono">{setNum || liveCol.setCode || 'YGO'}</span>
              </div>
            )}
          </div>

          <div className="vault-sheet-info">
            <div className="vault-sheet-toprow">
              <span className="vault-code-pill mono">{setNum || '—'}</span>
              {rarityText && <Rarity r={rarityText} />}
            </div>
            <h2 className="vault-sheet-name">{liveCard.name}</h2>
            <p className="muted small" style={{ margin: '2px 0 10px' }}>{liveCol.name}</p>

            {/* Primary Owned / Not Owned segmented toggle */}
            <div className="vault-owned-switch" role="group" aria-label="Ownership status">
              <button
                type="button"
                className={`vault-switch-btn ${liveCard.owned ? 'active-owned' : ''}`}
                onClick={() => setOwned(true)}
                aria-pressed={liveCard.owned}
              >
                ✓ Owned
              </button>
              <button
                type="button"
                className={`vault-switch-btn ${!liveCard.owned ? 'active-missing' : ''}`}
                onClick={() => setOwned(false)}
                aria-pressed={!liveCard.owned}
              >
                Not Owned
              </button>
            </div>

            {/* Value & Collection Date summary */}
            <div className="vault-sheet-facts">
              <div className="vault-fact">
                <span className="muted small">Market Value</span>
                <strong className="mono gold-text">{priceText || '—'}</strong>
              </div>
              <div className="vault-fact">
                <span className="muted small">Collection Date</span>
                <label className="vault-date-wrap">
                  <input
                    className="input tiny"
                    type="date"
                    aria-label={`Collection date for ${liveCard.name}`}
                    defaultValue={liveCard.addedAt ? localDateInput(liveCard.addedAt) : ''}
                    key={liveCard.addedAt ?? 'none'}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
                        dispatch({
                          type: 'setAddedAt',
                          collectionId: liveCol.id,
                          cardId: liveCard.id,
                          rowKey: rowKey(liveCard),
                          addedAt: new Date(`${v}T12:00:00`).toISOString(),
                        });
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          </div>

          <button type="button" className="vault-sheet-close" onClick={onClose} aria-label="Close card details">✕</button>
        </div>

        {/* Rarity Values & Owned Details — expands cleanly when Owned */}
        {liveCard.owned && (
          <div className="vault-sheet-owned-panel">
            <div className="vault-sheet-section-title">Rarity &amp; Edition Values</div>

            {usesSetRarityChoice(liveCol) && allRarities.length > 0 && (
              <div className="vault-rarity-list">
                {allRarities.map((p) => {
                  const selected = (activePrintingId ?? '').toLowerCase() === p.id.toLowerCase();
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`vault-rarity-option ${selected ? 'on' : ''}`}
                      onClick={() => dispatch({
                        type: 'setOwnedPrinting',
                        collectionId: liveCol.id,
                        cardId: liveCard.id,
                        rowKey: rowKey(liveCard),
                        printingId: p.id,
                        printing: p,
                        addRarity: false,
                      })}
                    >
                      <span className="vault-rarity-opt-left">
                        <Rarity r={p.rarity} />
                        <span className="mono small muted">{p.number}</span>
                      </span>
                      <span className="mono gold-text">{formatPrintingPrices(p, money)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {usesSetRarityChoice(liveCol) && (
              <div style={{ marginTop: 8 }}>
                <SetRarityChips
                  it={liveItem}
                  extra={extraScanPrintings}
                  onPick={(it, p) => dispatch({
                    type: 'setOwnedPrinting',
                    collectionId: it.col.id,
                    cardId: it.card.id,
                    rowKey: rowKey(it.card),
                    printingId: p.id,
                    printing: p,
                    addRarity: true,
                  })}
                />
              </div>
            )}

            {usesNamePrintings(liveCol) && (
              <div style={{ marginTop: 8 }}>
                <button type="button" className="btn ghost small" onClick={() => setPickingNamePrinting((v) => !v)}>
                  {pickingNamePrinting ? 'Hide printing picker' : 'Change printing / rarity'}
                </button>
                {pickingNamePrinting && (
                  <PrintingPicker
                    card={liveCard}
                    onClose={() => setPickingNamePrinting(false)}
                    onPick={(h) => {
                      dispatch({
                        type: 'setOwnedPrinting',
                        collectionId: liveCol.id,
                        cardId: liveCard.id,
                        rowKey: rowKey(liveCard),
                        printingId: h.id,
                        printing: {
                          id: h.id,
                          label: h.setName,
                          number: h.setCode,
                          rarity: h.rarity,
                          price: h.price,
                          price1st: h.price1st ?? null,
                          priceLe: h.priceLe ?? null,
                        },
                      });
                      setPickingNamePrinting(false);
                    }}
                  />
                )}
              </div>
            )}

            {/* Edition + Condition + Qty + Paid */}
            <div className="vault-sheet-meta-row">
              {!leOnly && (
                <div className="vault-edition-pills" role="group" aria-label="Edition">
                  <button
                    type="button"
                    className={`chip-print ${activeEdition === '1st' ? 'on' : ''}`}
                    onClick={() => dispatch({ type: 'setOwnedEdition', collectionId: liveCol.id, cardId: liveCard.id, rowKey: rowKey(liveCard), edition: activeEdition === '1st' ? 'unl' : '1st' })}
                  >
                    1st Ed
                  </button>
                  <button
                    type="button"
                    className={`chip-print ${activeEdition === 'unl' ? 'on' : ''}`}
                    onClick={() => dispatch({ type: 'setOwnedEdition', collectionId: liveCol.id, cardId: liveCard.id, rowKey: rowKey(liveCard), edition: 'unl' })}
                  >
                    Unlimited
                  </button>
                </div>
              )}
              {leOnly && <span className="chip-print on">Limited Edition</span>}
              <OwnedMeta it={liveItem} />
            </div>

            <div className="vault-sheet-paid-row">
              <label className="small">
                Paid $
                <input
                  className="input tiny"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  defaultValue={liveCard.paid ?? ''}
                  placeholder="optional"
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    const n = v === '' ? null : parseFloat(v);
                    if ((n ?? null) !== (liveCard.paid ?? null) && (n == null || n >= 0)) {
                      dispatch({ type: 'setCardMeta', collectionId: liveCol.id, cardId: liveCard.id, rowKey: rowKey(liveCard), paid: n });
                    }
                  }}
                />
              </label>
              <span className="muted small">
                {liveCard.addedAt ? `Collected ${shortDate(liveCard.addedAt)}` : 'Not dated yet'}
              </span>
            </div>

            <ExtraOwnedList col={liveCol} card={liveCard} />
          </div>
        )}

        <AllPrintingsPanel name={liveCard.name} currentCode={numberFor(liveCard, liveCol)} />

        <div className="vault-sheet-foot">
          <button type="button" className="btn ghost small" onClick={() => { onClose(); go(`/card/${encodeURIComponent(liveCard.name)}`); }}>
            Full Card Page →
          </button>
          {onRemove && (
            <button type="button" className="btn ghost small danger" onClick={() => { onRemove(liveItem); onClose(); }}>
              Remove
            </button>
          )}
          <button type="button" className="btn small" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
