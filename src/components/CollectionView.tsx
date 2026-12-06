import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { computeStats, isUpcomingDate, money, rarityBreakdown, setListNeedsReload } from '../lib/stats';
import { itemsOf, useFilters, useFiltered, type Item } from '../lib/filter';
import { CardTable, Empty, Progress, Rarity, Ring, Stat } from './ui';
import { FilterBar } from './Filters';
import { attachSetCards, cardsFromSetInfo } from '../lib/catalog';
import { getCardsInSet, searchCards, type CardInfo } from '../lib/ygo';
import { go } from '../lib/useHash';

export function CollectionView({ id, onOpen }: { id: string; onOpen: (it: Item) => void }) {
  const { state, dispatch } = useStore();
  const col = state.data.collections.find((c) => c.id === id);
  const [f, set] = useFilters({ groupBy: col?.kind === 'binder' ? 'set' : 'none' });
  const [more, setMore] = useState(false);
  const [allRar, setAllRar] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [loadingSet, setLoadingSet] = useState(false);
  const [rename, setRename] = useState('');
  const [adding, setAdding] = useState('');
  const [hits, setHits] = useState<CardInfo[]>([]);
  const [addMsg, setAddMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const items = useMemo(() => (col ? itemsOf([col]) : []), [col]);
  const shown = useFiltered(items, f);
  const stats = useMemo(() => computeStats(col?.cards ?? []), [col]);
  const rar = useMemo(() => rarityBreakdown(col?.cards ?? []), [col]);

  useEffect(() => {
    if (!col?.isNew) return;
    dispatch({ type: 'patchCollection', id: col.id, patch: { isNew: undefined } });
  }, [col?.id, col?.isNew, dispatch]);

  useEffect(() => {
    if (!col || !setListNeedsReload(col)) return;
    let dead = false;
    const target = col;
    setLoadingSet(true); setLoadErr('');
    getCardsInSet(target.name)
      .then((infos) => {
        if (dead) return;
        const incoming = cardsFromSetInfo(infos, target.name, target.setCode ?? '', target.id);
        const next = attachSetCards(target, incoming);
        dispatch({ type: 'setCards', collectionId: target.id, cards: next.cards });
      })
      .catch((e: Error) => { if (!dead) setLoadErr(e.message); })
      .finally(() => { if (!dead) setLoadingSet(false); });
    return () => { dead = true; };
  }, [col?.id, col?.cardsLoaded, col?.officialCount, col?.cards.length, dispatch]);

  useEffect(() => {
    const q = adding.trim();
    if (q.length < 2) { setHits([]); return; }
    let dead = false;
    const t = setTimeout(() => {
      searchCards(q, 0, 8).then((r) => { if (!dead) setHits(r.cards); }).catch(() => { if (!dead) setHits([]); });
    }, 300);
    return () => { dead = true; clearTimeout(t); };
  }, [adding]);

  if (!col) return <Empty>Collection not found. <a href="#/">Back to dashboard</a></Empty>;
  const rep = col.reported;
  const badge = (() => {
    if (!rep || rep.total == null) return undefined;
    if (rep.total !== stats.total) return <span className="warn">sheet listed {rep.total} cards</span>;
    const ownedDiff = rep.owned != null && rep.owned !== stats.owned;
    const costDiff = rep.cost != null && Math.abs(rep.cost - stats.cost) >= 0.02;
    if (ownedDiff || costDiff) return <span className="muted">edited since import</span>;
    return <span className="ok">✓ matches your sheet</span>;
  })();

  const addInfo = (info: CardInfo) => {
    if (col.cards.some((c) => c.name.toLowerCase() === info.name.toLowerCase())) {
      setAddMsg({ ok: false, text: `${info.name} is already in this collection.` });
      return;
    }
    const p = info.printings[0];
    dispatch({
      type: 'addCard',
      collectionId: col.id,
      card: { id: `${col.id}:${Date.now()}`, number: p?.setCode ?? '', name: info.name, rarity: p?.rarity ?? '', price: p?.price ?? info.tcgplayerPrice, owned: false, ownedUpdatedAt: new Date().toISOString(), set: p?.setName },
    });
    setAddMsg({ ok: true, text: `Added ${info.name} (not marked owned).` });
    setAdding(''); setHits([]);
  };

  const removeSelf = () => {
    if (!confirm(`Delete “${col.name}” and its ${col.cards.length} cards from this browser? This can also sync as a deletion.`)) return;
    dispatch({ type: 'removeCollection', id: col.id });
    go('/');
  };

  return (
    <>
      <a className="back" href="#/">← All collections</a>
      <section className="summary">
        <Ring pct={stats.pct} />
        <div className="grow">
          <h1 className="title">{col.name}</h1>
          <div className="muted small">
            {col.kind === 'binder' ? 'Binder' : col.kind === 'custom' ? 'Custom collection' : 'Set'}
            {col.series === 'main' ? ' · Main Booster' : col.series === 'side' ? ' · Side Booster' : ''}
            {col.setCode ? ` · ${col.setCode}` : ''}{col.trunk ? ` · ${col.trunk}` : ''}{col.pages ? ` · pages ${col.pages}` : ''}
            {col.tcgDate ? (isUpcomingDate(col.tcgDate) ? ` · Upcoming ${col.tcgDate}` : ` · ${col.tcgDate}`) : ''}
          </div>
          <Progress pct={stats.pct} label="Completion" />
        </div>
        <div className="stats">
          <Stat label="Owned" value={`${stats.owned} / ${stats.total || col.officialCount || 0}`} />
          <Stat label="Value owned" value={money(stats.ownedValue)} sub={`of ${money(stats.value)}`} />
          <Stat label="To complete" value={money(stats.cost)} sub={badge} />
        </div>
      </section>

      {loadingSet && <p className="muted">Loading the card list for this set…</p>}
      {loadErr && <div className="notice bad">{loadErr}</div>}

      {col.kind === 'custom' && (
        <section className="panel">
          <h2>Add a card</h2>
          <input className="input grow" type="search" placeholder="Search the card database…" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Add card by name" />
          {addMsg && <div className={`notice ${addMsg.ok ? 'ok' : 'bad'}`} role="status">{addMsg.text}</div>}
          {hits.length > 0 && (
            <div className="table" style={{ marginTop: 8 }}>
              {hits.map((h) => (
                <button key={h.id} className="row row-as-btn" onClick={() => addInfo(h)}>
                  <div className="row-main"><span className="row-name">{h.name}</span><span className="row-sub">{h.type}</span></div>
                  <span className="muted small">Add</span>
                </button>
              ))}
            </div>
          )}
          <div className="hero-actions" style={{ justifyContent: 'flex-start', marginTop: 12 }}>
            <input className="input" value={rename || col.name} onChange={(e) => setRename(e.target.value)} aria-label="Rename collection" />
            <button className="btn" disabled={!rename.trim() || rename.trim() === col.name} onClick={() => { dispatch({ type: 'patchCollection', id: col.id, patch: { name: rename.trim() } }); setRename(''); }}>Rename</button>
            <button className="btn danger" onClick={removeSelf}>Delete collection</button>
          </div>
        </section>
      )}

      <section className="rarity-bars">
        {rar.slice(0, allRar ? rar.length : 6).map((r) => (
          <div key={r.rarity} className="rbar">
            <Rarity r={r.rarity} />
            <Progress pct={(r.owned / r.total) * 100} label={`${r.rarity} completion`} />
            <span className="muted small mono">{r.owned}/{r.total}</span>
          </div>
        ))}
        {rar.length > 6 && <button className="btn ghost small" onClick={() => setAllRar(!allRar)}>{allRar ? 'Fewer rarities' : `+${rar.length - 6} more rarities`}</button>}
      </section>

      {col.description && (
        <p className="muted small desc" onClick={() => setMore(!more)} style={{ cursor: 'pointer' }}>
          {more || col.description.length < 220 ? col.description : `${col.description.slice(0, 200)}… (tap to expand)`}
        </p>
      )}

      <FilterBar f={f} set={set} rarities={rar.map((r) => r.rarity)} groupOptions />
      <div className="muted small count">{shown.length.toLocaleString()} cards · {money(shown.reduce((a, x) => a + (x.card.owned ? 0 : x.card.price ?? 0), 0))} still needed in this view</div>
      <CardTable
        items={shown}
        groupBy={f.groupBy}
        onOpen={onOpen}
        onToggle={(it) => dispatch({ type: 'toggle', collectionId: it.col.id, cardId: it.card.id })}
        onRemove={col.kind === 'custom' ? (it) => dispatch({ type: 'removeCard', collectionId: it.col.id, cardId: it.card.id }) : undefined}
      />
      {col.kind === 'custom' && shown.length > 0 && (
        <p className="muted small">Tip: open a card for printings and prices. Use Remove on a row to drop it from this collection.</p>
      )}
    </>
  );
}
