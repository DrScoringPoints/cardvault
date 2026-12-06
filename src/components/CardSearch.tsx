import { useEffect, useMemo, useState } from 'react';
import { searchCards, type CardInfo } from '../lib/ygo';
import { itemsOf, useFilters, useFiltered } from '../lib/filter';
import { useStore } from '../lib/useStore';
import { go } from '../lib/useHash';
import { CardTable, Empty } from './ui';
import { FilterBar } from './Filters';
import { Rarity } from './ui';

export function CardSearch({ initialQ }: { initialQ: string }) {
  const { state, dispatch } = useStore();
  const [q, setQ] = useState(initialQ);
  const [api, setApi] = useState<{ cards: CardInfo[]; more: boolean } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, set] = useFilters({ q: initialQ, sort: 'name' });
  const local = useFiltered(useMemo(() => itemsOf(state.data.collections), [state.data.collections]), { ...f, q });
  const rarities = useMemo(() => [...new Set(local.map((i) => i.card.rarity).filter(Boolean))].sort(), [local]);

  useEffect(() => { setQ(initialQ); }, [initialQ]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setApi(null); setErr(''); return; }
    let dead = false;
    const t = setTimeout(() => {
      setBusy(true); setErr('');
      searchCards(term).then((res) => { if (!dead) setApi(res); })
        .catch((e: Error) => { if (!dead) { setApi(null); setErr(e.message); } })
        .finally(() => { if (!dead) setBusy(false); });
    }, 300);
    return () => { dead = true; clearTimeout(t); };
  }, [q]);

  return (
    <>
      <h1 className="title">Search cards</h1>
      <p className="muted small">Search the public card database, or just the cards already in your collections.</p>
      <div className="filters">
        <input className="input grow" type="search" placeholder="Card name…" value={q} autoFocus
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(`/search/${encodeURIComponent(q.trim())}`); }} aria-label="Search all cards" />
      </div>
      {err && <div className="notice bad">{err}</div>}

      <section className="group">
        <h2>All cards {busy ? <span className="muted small">Searching…</span> : api ? <span className="muted small">{api.cards.length}{api.more ? '+' : ''}</span> : null}</h2>
        {q.trim().length < 2 && <Empty>Type at least two letters to search the card database.</Empty>}
        {api && !api.cards.length && !busy && <Empty>No cards matched “{q.trim()}”.</Empty>}
        <div className="table">
          {api?.cards.map((c) => (
            <button key={c.id} className="row row-as-btn" onClick={() => go(`/card/${encodeURIComponent(c.name)}`)}>
              <div className="row-main">
                <span className="row-name">{c.name}</span>
                <span className="row-sub">{c.type}</span>
              </div>
              {c.printings[0] && <Rarity r={c.printings[0].rarity} />}
            </button>
          ))}
        </div>
      </section>

      {state.data.collections.length > 0 && (
        <section className="group">
          <h2>In your collection</h2>
          <FilterBar f={{ ...f, q }} set={(p) => { if (p.q != null) setQ(p.q); set(p); }} rarities={rarities} groupOptions showCollectionGroup />
          <CardTable items={local} groupBy={f.groupBy} showCollection
            onOpen={(it) => go(`/card/${encodeURIComponent(it.card.name)}`)}
            onToggle={(it) => dispatch({ type: 'toggle', collectionId: it.col.id, cardId: it.card.id })} />
        </section>
      )}
    </>
  );
}
