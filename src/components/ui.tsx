import { rowKey } from '../lib/row-identity';
import { useStore } from '../lib/useStore';
import { isStuckMultiRarity, liveExtras, ownedRarityCount, rowOwnsRarity } from '../lib/extra-owned';
import { ExtraOwnedList } from './ExtraOwnedList';
import { CONDITIONS, type CardCondition } from '../lib/types';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { shortDate } from '../lib/format';
import type { Collection } from '../lib/types';
import { isLimitedEditionCard } from '../lib/limited-edition';
import { formatBinderCardPrice, formatCardPrice, money, missingFirstEditionPrice, numberFor, ownedEditionOf, ownedPrintingLabel, ownedPrintingOf, rarityFor, setRarityVariants, usesNamePrintings, usesSetRarityChoice } from '../lib/printings';
import type { CardPrinting } from '../lib/types';
import type { OwnedEdition } from '../lib/types';
import { computeStats, isUpcomingDate, rarityClass, tileProgress } from '../lib/stats';
import { isPersonalBinder } from '../lib/binders';
import { officialCardName } from '../lib/blgg-art';
import type { FilterState, Item } from '../lib/filter';

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7c5cff" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs>
      <rect x="14" y="16" width="26" height="36" rx="4" fill="none" stroke="url(#lg)" strokeWidth="4" transform="rotate(-12 27 34)" />
      <rect x="24" y="12" width="26" height="36" rx="4" fill="url(#lg)" transform="rotate(8 37 30)" />
    </svg>
  );
}

export function Progress({ pct, label, tone }: { pct: number; label?: string; tone?: 'done' }) {
  const p = Math.max(0, Math.min(100, pct));
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={`progress-fill ${p >= 100 || tone === 'done' ? 'done' : ''}`} style={{ width: `${p}%` }} />
    </div>
  );
}

export function Ring({ pct, size = 84 }: { pct: number; size?: number }) {
  const r = (size - 10) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return (
    <svg width={size} height={size} className="ring" role="img" aria-label={`${p.toFixed(1)}% complete`}>
      <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7c5cff" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="8" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#rg)" strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-text">{p.toFixed(p >= 99.95 || p === 0 ? 0 : 1)}%</text>
    </svg>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="stat"><div className="stat-label">{label}</div><div className="stat-value">{value}</div>{sub && <div className="stat-sub">{sub}</div>}</div>;
}

export function Rarity({ r }: { r: string }) {
  return r ? <span className={`rarity ${rarityClass(r)}`}>{r}</span> : null;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function CollectionTile({ col, onOpen, pinned, onTogglePin, compact }: {
  col: Collection; onOpen: () => void; pinned?: boolean; onTogglePin?: () => void; compact?: boolean;
}) {
  const personal = isPersonalBinder(col);
  const t = useMemo(() => tileProgress(col), [col]);
  const stats = useMemo(() => (personal ? computeStats(col.cards) : null), [col, personal]);
  const star = onTogglePin ? (
    <button type="button" className={`tile-star ${pinned ? 'on' : ''}`} aria-pressed={!!pinned} aria-label={pinned ? `Unpin ${col.name}` : `Pin ${col.name}`} onClick={onTogglePin}>★</button>
  ) : null;
  const pct = personal ? (stats ? money(stats.ownedValue) : '') : (t.pending ? '—' : `${t.pct.toFixed(t.pct === 100 ? 0 : 1)}%`);
  if (compact) {
    return (
      <div className="tile tile-list">
        {star}
        <button type="button" className="tile-open" onClick={onOpen}>
          <span className="mono tile-code">{col.setCode || '—'}</span>
          <span className="tile-name">{col.name}</span>
          {!personal && <Progress pct={t.pct} label={`${col.name} completion`} />}
          <span className="tile-pct">{pct}</span>
        </button>
      </div>
    );
  }
  return (
    <div className="tile">
      {star}
      <button type="button" className="tile-open" onClick={onOpen}>
        <div className="tile-top">
          <div className="tile-name">{col.name}{col.isNew && <span className="badge-new">New</span>}{isUpcomingDate(col.tcgDate) && <span className="badge-upcoming">Upcoming {col.tcgDate}</span>}</div>
          <div className="tile-pct">{pct}</div>
        </div>
        {!personal && <Progress pct={t.pct} label={`${col.name} completion`} />}
        <div className="tile-meta">
          <span>{personal ? `${col.cards.length} card${col.cards.length === 1 ? '' : 's'}` : t.countLabel}</span>
          <span>{personal ? '' : t.status}</span>
        </div>
        {col.trunk && <div className="tile-sub">Binder {col.trunk}{col.pages ? ` · pages ${col.pages}` : ''}</div>}
        {col.pages && !col.trunk && <div className="tile-sub">Binder pages {col.pages}</div>}
        {col.tcgDate && !col.pages && <div className="tile-sub">TCG {col.tcgDate}</div>}
      </button>
    </div>
  );
}

interface Entry { head?: string; item?: Item; count?: number; owned?: number }

export function CardTable({ items, groupBy, showCollection, onToggle, onOpen, onRemove, onSetPrinting, onPickOwnedPrinting, onSetEdition, onPickSetRarity, pickingCardId, renderPicker, pageSize = 200 }: {
  items: Item[]; groupBy: FilterState['groupBy']; showCollection?: boolean;
  onToggle: (it: Item) => void; onOpen: (it: Item) => void; onRemove?: (it: Item) => void;
  onSetPrinting?: (it: Item, printingId: string) => void; onPickOwnedPrinting?: (it: Item) => void;
  onSetEdition?: (it: Item, edition: OwnedEdition) => void; pageSize?: number;
  /** Plain set rows whose set code has several rarities: mark the row owned as this rarity. */
  onPickSetRarity?: (it: Item, printing: CardPrinting) => void;
  /** The row whose printing picker is open, and how to draw that picker right under it. */
  pickingCardId?: string; renderPicker?: (it: Item) => ReactNode;
}) {
  const [shown, setShown] = useState(pageSize);
  const entries = useMemo(() => {
    if (groupBy === 'none') return items.map((item): Entry => ({ item }));
    const keyOf = (it: Item) => groupBy === 'set' ? (it.card.set ?? it.card.group ?? 'Other') : groupBy === 'rarity' ? (rarityFor(it.card, it.col) || 'Unknown') : it.col.name;
    const order: string[] = [];
    const map = new Map<string, Item[]>();
    for (const it of items) { const k = keyOf(it); if (!map.has(k)) { map.set(k, []); order.push(k); } map.get(k)!.push(it); }
    return order.flatMap((k): Entry[] => [{ head: k, count: map.get(k)!.length, owned: map.get(k)!.filter((x) => x.card.owned).length }, ...map.get(k)!.map((item) => ({ item }))]);
  }, [items, groupBy]);
  const slice = entries.slice(0, shown);
  if (!items.length) return <Empty>No cards match these filters.</Empty>;
  return (
    <div className="table" role="list">
      {slice.map((e, i) => e.head != null ? (
        <div className="group-head" key={`h${i}`}><span>{e.head}</span><span className="muted">{e.owned}/{e.count}</span></div>
      ) : (
        <Fragment key={e.item!.card.id + (showCollection ? e.item!.col.id : '')}>
        <CardRow picking={e.item!.card.id === pickingCardId} it={e.item!} showCollection={showCollection} hideSet={groupBy === 'set'} onToggle={onToggle} onOpen={onOpen} onRemove={onRemove} onSetPrinting={onSetPrinting} onPickOwnedPrinting={onPickOwnedPrinting} onSetEdition={onSetEdition} onPickSetRarity={onPickSetRarity} />
          {renderPicker?.(e.item!)}
        </Fragment>
      ))}
      {shown < entries.length && (
        <div className="more">
          <button className="btn" onClick={() => setShown(shown + pageSize * 2)}>Show more ({entries.length - shown} left)</button>
          <button className="btn ghost" onClick={() => setShown(entries.length)}>Show all</button>
        </div>
      )}
    </div>
  );
}

function CardRow({ it, picking, showCollection, hideSet, onToggle, onOpen, onRemove, onSetPrinting, onPickOwnedPrinting, onSetEdition, onPickSetRarity }: { it: Item; picking?: boolean; showCollection?: boolean; hideSet?: boolean; onToggle: (it: Item) => void; onOpen: (it: Item) => void; onRemove?: (it: Item) => void; onSetPrinting?: (it: Item, printingId: string) => void; onPickOwnedPrinting?: (it: Item) => void; onSetEdition?: (it: Item, edition: OwnedEdition) => void; onPickSetRarity?: (it: Item, printing: CardPrinting) => void }) {
  const { card, col } = it;
  const printings = card.printings ?? [];
  const selected = ownedPrintingOf(card, col);
  const nameOnly = usesNamePrintings(col);
  const firstOn = ownedEditionOf(card) === '1st';
  const limited = isLimitedEditionCard(card, col);
  return (
    <div className={`row ${card.owned ? 'owned' : ''} ${nameOnly ? 'name-only' : ''} ${picking ? 'picking' : ''}`} role="listitem">
      <button className={`check ${card.owned ? 'on' : ''}`} onClick={() => onToggle(it)} aria-pressed={card.owned} aria-label={`${card.owned ? 'Mark not owned' : 'Mark owned'}: ${card.name}`}>
        {card.owned ? '✓' : ''}
      </button>
      <div className="row-main-wrap">
        <button className="row-main" onClick={() => onOpen(it)}>
          <span className="row-name">{officialCardName(card.name)}</span>
          {!nameOnly && (
            <span className="row-sub">
              <span className="mono">{numberFor(card, col)}</span>
              {showCollection && <span className="chip">{col.name}</span>}
              {!showCollection && !hideSet && card.set && <span className="chip">{card.set}</span>}
            </span>
          )}
          {nameOnly && showCollection && <span className="row-sub"><span className="chip">{col.name}</span></span>}
          {card.owned && card.addedAt && <span className="row-added muted small">Added {shortDate(card.addedAt)}</span>}
        </button>
        {nameOnly && card.owned && (
          <button
            type="button"
            className="row-owned-print"
            onClick={() => onPickOwnedPrinting?.(it)}
            aria-label={`Owned printing of ${card.name}: ${ownedPrintingLabel(card, col) || 'choose printing'}. Tap to change.`}
          >
            {ownedPrintingLabel(card, col) || 'Choose printing'}
          </button>
        )}
        {!nameOnly && onSetPrinting && printings.length > 1 && (
          printings.length <= 4 ? (
            <span className="printing-chips">
              {printings.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`chip-print ${selected === p.id ? 'on' : ''}`}
                  aria-pressed={selected === p.id}
                  title={`${p.label} · ${p.number} · ${p.rarity}${p.price != null ? ` · $${p.price}` : ''}`}
                  onClick={() => onSetPrinting(it, p.id)}
                >{p.label}</button>
              ))}
            </span>
          ) : (
            <span className="printing-chips">
              <select
                className="print-select"
                aria-label={`Printing of ${card.name}`}
                value={selected ?? ''}
                onChange={(e) => { const id = e.target.value; if (id) onSetPrinting(it, id); }}
              >
                <option value="" disabled>Choose printing</option>
                {printings.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} · {p.number} · {p.rarity}{p.price != null ? ` · $${p.price}` : ''}
                  </option>
                ))}
              </select>
            </span>
          )
        )}
        {onPickSetRarity && usesSetRarityChoice(col) && <SetRarityChips it={it} onPick={onPickSetRarity} />}
        {card.owned && <OwnedMeta it={it} />}
        {liveExtras(card).length > 0 && <ExtraOwnedList col={col} card={card} />}
        {onSetEdition && card.owned && (
          <span className="printing-chips">
            {limited || ownedEditionOf(card) === 'le' ? (
              <span className="chip-print on" title="Limited Edition">Limited Edition</span>
            ) : (
              <button
                type="button"
                className={`chip-print ${firstOn ? 'on' : ''}`}
                aria-pressed={firstOn}
                title={firstOn
                  ? (missingFirstEditionPrice(card, col) ? 'No 1st Edition price listed; Unlimited is used in totals' : 'Marked as 1st Edition')
                  : 'Mark as 1st Edition'}
                onClick={() => onSetEdition(it, firstOn ? 'unl' : '1st')}
              >1st Ed</button>
            )}
          </span>
        )}
      </div>
      {!nameOnly && <Rarity r={rarityFor(card, col)} />}
      <span className="price mono">{isPersonalBinder(col) ? formatBinderCardPrice(card, col) : formatCardPrice(card, col)}</span>
      {!nameOnly && <span className="slot mono">{card.page ? `p${card.page}${card.slot ? `·${card.slot}` : ''}` : ''}</span>}
      {onRemove && <button className="btn ghost row-remove" onClick={() => onRemove(it)} aria-label={`Remove ${card.name}`}>Remove</button>}
    </div>
  );
}

/** Condition + quantity pickers on an owned row. */
export function OwnedMeta({ it }: { it: Item }) {
  const { dispatch } = useStore();
  const { card, col } = it;
  return (
    <span className="printing-chips owned-meta">
      <select className="print-select tiny-select" value={card.condition ?? 'NM'} aria-label={`Condition of ${card.name}`}
        onChange={(e) => dispatch({ type: 'setCardMeta', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), condition: e.target.value as CardCondition })}>
        {CONDITIONS.map((c) => <option key={c} value={c}>{c === 'DMG' ? 'Damaged' : c}</option>)}
      </select>
      <select className="print-select tiny-select" value={card.qty ?? 1} aria-label={`Copies of ${card.name}`}
        onChange={(e) => dispatch({ type: 'setCardMeta', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), qty: Number(e.target.value) })}>
        {Array.from({ length: Math.max(10, card.qty ?? 1) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>×{n}</option>)}
      </select>
    </span>
  );
}

/** Plain set row: one chip per rarity of this set code (MZMU-EN020 Collector's Rare / Super Rare). Lit when that rarity is owned. Tap to own it; the row switches to that rarity and the old rarity stops being owned (vc64). */
export function SetRarityChips({ it, onPick, extra = [] }: { it: Item; onPick: (it: Item, printing: CardPrinting) => void; extra?: CardPrinting[] }) {
  const { dispatch } = useStore();
  const { card, col } = it;
  const variants = setRarityVariants(card, extra);
  if (variants.length < 2) return null;
  const rowOwned = card.owned || liveExtras(card).length > 0;
  const others = rowOwned ? variants.filter((p) => !rowOwnsRarity(card, p.id)) : [];
  return (
    <>
      <span className="printing-chips set-rarity-chips" role="group" aria-label={`Rarity of ${card.name} in ${col.name}`}>
        {variants.map((p) => {
          const on = rowOwnsRarity(card, p.id);
          return (
            <button
              key={p.id}
              type="button"
              className={`chip-print ${on ? 'on' : ''}`}
              aria-pressed={on}
              title={`${p.number} · ${p.rarity}${p.price != null ? ` · $${p.price}` : ''}${on ? '' : ' · tap to switch to this rarity'}`}
              onClick={() => onPick(it, p)}
            >{p.rarity}</button>
          );
        })}
      </span>
      {isStuckMultiRarity(col, card) && (
        <span className="rarity-stuck-hint" role="note">Owned as {ownedRarityCount(card)} rarities, tap the one you have</span>
      )}
      {others.length > 0 && (
        <span className="printing-chips keep-both-chips" role="group" aria-label={`Keep both rarities of ${card.name}`}>
          {others.map((p) => (
            <button
              key={p.id}
              type="button"
              className="chip-print keep-both"
              aria-label={`Keep both: also own ${p.rarity} of ${card.name}`}
              onClick={() => dispatch({ type: 'setOwnedPrinting', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), printingId: p.id, printing: p, keepBoth: true })}
            >＋ Keep both: {p.rarity}</button>
          ))}
        </span>
      )}
    </>
  );
}
