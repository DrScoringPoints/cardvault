import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/useStore';
import { getCardInfo, type CardInfo } from '../lib/ygo';
import { money } from '../lib/stats';
import { mergeAllPrintings, printingKey, printingPriceText, type AllPrintingRow } from '../lib/all-printings';
import { foldName } from '../lib/name-search';
import { rarityClass } from '../lib/stats';
import { PRINTINGS_PER_PAGE, artUrl, artVariantLabel, pageCount, rowKeyOf, shortRarityLabel } from '../lib/card-page-view';
import { printingArtIndex } from '../lib/printing-art-map';
import { extendedArtProductFor } from '../lib/extended-art';
import { blggScanProduct, extraArtworksFor, replicaReplacement } from '../lib/blgg-art';
import { ExtArtImg } from './ExtArtImg';

type Order = 'set' | 'price-desc' | 'price-asc' | 'rarity';

/**
 * vc51 (Devin Dec 19 2026): every printing of this card in a paged 5x5 binder grid. Each distinct rarity and
 * art variant (Extended Art / Alt Art) of the same set code is its own tile with its own artwork and price.
 */
export function AllPrintingsPanel({ name, currentCode = '', info, selectedKey = '', onSelect, autoSelectCode = '', autoSelectRarity = '', selectedRow = null }: {
  name: string;
  currentCode?: string;
  info?: CardInfo | null;
  selectedKey?: string;
  onSelect?: (row: AllPrintingRow, artIndex: number) => void;
  /** vc55: a card opened from a set / Top 25 preselects the printing it was tapped on. */
  autoSelectCode?: string;
  autoSelectRarity?: string;
  selectedRow?: AllPrintingRow | null;
}) {
  const { state } = useStore();
  const [loaded, setLoaded] = useState<CardInfo | null>(info ?? null);
  const [failed, setFailed] = useState(false);
  const [order, setOrder] = useState<Order>('set');
  const [rarity, setRarity] = useState('');
  const [setQ, setSetQ] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (info) { setLoaded(info); return; }
    let dead = false;
    setFailed(false);
    getCardInfo(name).then((i) => { if (!dead) setLoaded(i); }).catch(() => { if (!dead) setFailed(true); });
    return () => { dead = true; };
  }, [name, info]);

  const all = useMemo(
    () => mergeAllPrintings(loaded?.name ?? name, loaded?.printings ?? [], state.data.collections, currentCode),
    [loaded, name, state.data.collections, currentCode],
  );
  const artIds = loaded?.imageIds?.length ? loaded.imageIds : loaded ? [loaded.id] : [];
  const artFor = (r: AllPrintingRow) => printingArtIndex(loaded?.name ?? name, r.setCode, r.rarity, artIds.length);

  const rarities = useMemo(() => {
    const seen: string[] = [];
    for (const r of all) { const k = r.rarity || 'Unknown'; if (!seen.includes(k)) seen.push(k); }
    return seen.sort((a, b) => a.localeCompare(b));
  }, [all, selectedRow]);
  const rows = useMemo(() => {
    const q = foldName(setQ);
    let list = all.filter((r) => (!rarity || (r.rarity || 'Unknown') === rarity) && (!q || foldName(r.setName + ' ' + r.setCode).includes(q)));
    if (order === 'price-desc' || order === 'price-asc') {
      const dir = order === 'price-desc' ? -1 : 1;
      list = [...list].sort((a, b) => {
        if (a.price == null && b.price == null) return 0;
        if (a.price == null) return 1;
        if (b.price == null) return -1;
        return (a.price - b.price) * dir;
      });
    } else if (order === 'rarity') {
      list = [...list].sort((a, b) => a.rarity.localeCompare(b.rarity) || a.setCode.localeCompare(b.setCode, undefined, { numeric: true }));
    }
    return list;
  }, [all, rarity, setQ, order]);
  useEffect(() => { setPage(0); }, [rarity, setQ, order, name]);
  const autoDone = useRef('');
  const autoRow = useRef<AllPrintingRow | null>(null);
  // Refresh the auto-selected printing when the full list (API prices, rarity spelling) replaces his stored rows.
  useEffect(() => {
    const prev = autoRow.current;
    if (!prev || !onSelect) return;
    const k = printingKey(prev.setCode, prev.rarity);
    const now = all.find((r) => printingKey(r.setCode, r.rarity) === k);
    if (selectedRow && printingKey(selectedRow.setCode, selectedRow.rarity) !== k) return; // he picked another tile himself
    if (now && now !== prev && (now.price !== prev.price || now.rarity !== prev.rarity || now.setName !== prev.setName || now.owned !== prev.owned)) {
      autoRow.current = now;
      onSelect(now, artFor(now));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);
  useEffect(() => {
    if (!autoSelectCode || !onSelect || !all.length) return;
    const sig = name + '|' + autoSelectCode + '|' + autoSelectRarity;
    if (autoDone.current === sig) return;
    const want = printingKey(autoSelectCode, autoSelectRarity);
    const exact = autoSelectRarity ? all.find((r) => printingKey(r.setCode, r.rarity) === want) : undefined;
    // The API list can arrive after his stored rows: keep waiting for the exact rarity while it is still loading.
    if (autoSelectRarity && !exact && !loaded) return;
    const hit = exact || all.find((r) => r.current && r.owned) || all.find((r) => r.current);
    if (!hit) return;
    autoDone.current = sig;
    autoRow.current = hit;
    const idx = rows.indexOf(hit);
    if (idx >= 0) setPage(Math.floor(idx / PRINTINGS_PER_PAGE));
    onSelect(hit, artFor(hit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, autoSelectCode, autoSelectRarity, name, loaded]);

  const priced = all.filter((r) => r.price != null).map((r) => r.price!);
  const ownedCount = all.filter((r) => r.owned).length;
  const pages = pageCount(rows.length);
  const cur = Math.min(page, pages - 1);
  const shown = rows.slice(cur * PRINTINGS_PER_PAGE, cur * PRINTINGS_PER_PAGE + PRINTINGS_PER_PAGE);

  return (
    <section className="panel all-printings" aria-label="All Printings & Alt Arts">
      <div className="all-printings-head">
        <h2>All Printings &amp; Alt Arts</h2>
      </div>
      <div className="all-printings-summary" aria-label="Printing summary">
        <span><small>Printings</small><b className="mono">{all.length}</b></span>
        <span><small>Lowest</small><b className="mono">{priced.length ? money(Math.min(...priced)) : '—'}</b></span>
        <span><small>Highest</small><b className="mono">{priced.length ? money(Math.max(...priced)) : '—'}</b></span>
        <span><small>Owned</small><b className="mono">{ownedCount}</b></span>
      </div>
      <div className="all-printings-chips" role="group" aria-label="Filter by rarity">
        <button type="button" className={'chip' + (!rarity ? ' on' : '')} onClick={() => setRarity('')}>All</button>
        {rarities.map((r) => (
          <button key={r} type="button" className={'chip' + (rarity === r ? ' on' : '')} onClick={() => setRarity(rarity === r ? '' : r)} title={r}>{shortRarityLabel(r)}{artVariantLabel(r) ? ' ' + artVariantLabel(r) : ''}</button>
        ))}
      </div>
      <div className="all-printings-tools">
        <input className="input" type="search" placeholder="Filter set…" value={setQ} onChange={(e) => setSetQ(e.target.value)} aria-label="Filter printings by set" />
        <select className="input" value={order} onChange={(e) => setOrder(e.target.value as Order)} aria-label="Sort printings">
          <option value="set">Set Code</option>
          <option value="price-desc">Price ↓</option>
          <option value="price-asc">Price ↑</option>
          <option value="rarity">Rarity</option>
        </select>
      </div>
      {!all.length && <p className="muted small">{failed ? 'Printing list unavailable offline right now.' : loaded ? 'No printings listed for this card.' : 'Loading printings…'}</p>}
      {all.length > 0 && !rows.length && <p className="muted small">No printings match this filter.</p>}
      {shown.length > 0 && (
        <div className="all-printings-grid" role="list" aria-label="Printings binder page">
          {shown.map((r) => {
            const key = rowKeyOf(r);
            const ai = artFor(r);
            const variant = artVariantLabel(r.rarity);
            const selected = !!selectedKey && printingKey(r.setCode, r.rarity) === printingKey(...(selectedKey.split('|') as [string, string]));
            return (
              <button
                key={key}
                type="button"
                role="listitem"
                className={'printing-tile' + (r.current ? ' is-current' : '') + (selected ? ' is-selected' : '')}
                data-current={r.current ? 'true' : undefined}
                data-selected={selected ? 'true' : undefined}
                data-art={ai}
                aria-pressed={selected}
                aria-label={`${r.setCode} ${r.rarity} ${printingPriceText(r.price, money)}`}
                title={`${r.setName} · ${r.rarity}`}
                onClick={() => onSelect?.(r, ai)}
              >
                <span className="printing-tile-art">
                  {(artIds[ai] != null || extendedArtProductFor(r.setCode, r.rarity) || blggScanProduct(r.setCode, r.rarity)) && <ExtArtImg productId={extendedArtProductFor(r.setCode, r.rarity) ?? blggScanProduct(r.setCode, r.rarity) ?? replicaReplacement(artIds[ai])} small fallback={artIds[ai] != null ? artUrl(artIds[ai], true) : null} alt="" loading="lazy" />}
                  {r.owned && <span className="printing-tile-owned" aria-label="Owned">★</span>}
                  {variant ? <span className="printing-tile-variant">{/extended/i.test(variant) ? 'EXT' : 'ALT'}</span> : extendedArtProductFor(r.setCode, r.rarity) ? <span className="printing-tile-variant">EXT</span> : ai > 0 || extraArtworksFor(loaded?.name ?? name).some((a) => a.code.toUpperCase() === r.setCode.toUpperCase()) ? <span className="printing-tile-variant">ALT</span> : null}
                </span>
                <span className="mono printing-tile-code">{r.setCode}</span>
                <span className={'printing-tile-rarity ' + rarityClass(r.rarity)}>{shortRarityLabel(r.rarity)}</span>
                {variant && <span className="printing-tile-variant-label">{variant}</span>}
                <span className={'mono printing-tile-price' + (r.price == null ? ' is-unpriced' : '')}>{printingPriceText(r.price, money)}</span>
              </button>
            );
          })}
        </div>
      )}
      {pages > 1 && (
        <div className="all-printings-pager" aria-label="Printing pages">
          <button type="button" className="vault-brass-arrow-btn" disabled={cur <= 0} onClick={() => setPage(cur - 1)} aria-label="Previous printings page">←</button>
          <span className="mono">Page {cur + 1} / {pages}</span>
          <button type="button" className="vault-brass-arrow-btn" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} aria-label="Next printings page">→</button>
        </div>
      )}
    </section>
  );
}
