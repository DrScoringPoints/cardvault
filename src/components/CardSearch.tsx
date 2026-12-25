import { rowKey } from '../lib/row-identity';
import { useEffect, useMemo, useState } from 'react';
import { searchCards, type CardInfo } from '../lib/ygo';
import { itemsOf, useFilters, useFiltered } from '../lib/filter';
import { useStore } from '../lib/useStore';
import { go } from '../lib/useHash';
import { CardTable, Empty } from './ui';
import { FilterBar } from './Filters';
import { Rarity } from './ui';
import { SetHitList } from './SetSearchBox';
import { looksLikeCardNumber, looksLikeSetCode, searchCollections, shouldSearchCardNames } from '../lib/set-search';
import { searchPrintings } from '../lib/printing-search';
import { officialCardName } from '../lib/blgg-art';

export function CardSearch({ initialQ }: { initialQ: string }) {
  const { state, dispatch } = useStore();
  const [q, setQ] = useState(initialQ);
  const [api, setApi] = useState<{ cards: CardInfo[]; more: boolean } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [f, set] = useFilters({ q: initialQ, sort: 'name' });
  const local = useFiltered(useMemo(() => itemsOf(state.data.collections), [state.data.collections]), { ...f, q });
  const rarities = useMemo(() => [...new Set(local.map((i) => i.card.rarity).filter(Boolean))].sort(), [local]);
  const setHits = useMemo(() => q.trim().length >= 3 ? searchCollections(q, state.data.collections) : [], [q, state.data.collections]);
  const [printHits, setPrintHits] = useState<Array<{ name: string; setCode: string; rarity: string; setName: string }>>([]);

  useEffect(() => { setQ(initialQ); }, [initialQ]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setApi(null); setPrintHits([]); setErr(''); return; }
    let dead = false;
    const t = setTimeout(() => {
      setBusy(true); setErr('');
      const codeish = looksLikeSetCode(term) || looksLikeCardNumber(term) || term.split(/\s+/).some((w) => looksLikeCardNumber(w) || looksLikeSetCode(w));
      const nameSearch = shouldSearchCardNames(term)
        ? searchCards(term).then((res) => { if (!dead) setApi(res); })
        : Promise.resolve().then(() => { if (!dead) setApi(null); });
      const printSearch = codeish
        ? searchPrintings(term, state.data.collections, { allowNetwork: true, limit: 24 }).then((hits) => { if (!dead) setPrintHits(hits); })
        : Promise.resolve().then(() => { if (!dead) setPrintHits([]); });
      Promise.all([nameSearch, printSearch])
        .catch((e: Error) => { if (!dead) { setApi(null); setPrintHits([]); setErr(e.message); } })
        .finally(() => { if (!dead) setBusy(false); });
    }, 300);
    return () => { dead = true; clearTimeout(t); };
  }, [q, state.data.collections]);

  return (
    <>
      <div className="vault-scanner-hero">
        <div className="vault-kicker">OPTICAL VAULT SCANNER &amp; CARD LOOKUP</div>
        <h1 className="title" style={{ margin: '4px 0 6px' }}>Card Scanner</h1>
        <p className="muted small" style={{ margin: 0 }}>Scan a card with your phone camera to jump straight into its trunk grid, or type a card name / set code below.</p>
        {typeof window !== 'undefined' && window.CardVaultScanner && (
          <button
            type="button"
            className="btn vault-brass-btn"
            style={{ marginTop: 12 }}
            onClick={() => window.CardVaultScanner?.open('', 0)}
          >
            📷 Launch Camera Scanner
          </button>
        )}
      </div>
      <div className="filters">
        <input className="input grow" type="search" placeholder="Card name or set code…" value={q} autoFocus
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(`/search/${encodeURIComponent(q.trim())}`); }} aria-label="Search all cards" />
      </div>
      {err && <div className="notice bad">{err}</div>}

      <SetHitList hits={setHits} />

      {printHits.length > 0 && (
        <section className="group">
          <h2>Printings <span className="muted small">{printHits.length}</span></h2>
          <div className="table">
            {printHits.map((h, i) => (
              <button key={`${h.name}|${h.setCode}|${h.rarity}|${i}`} className="row row-as-btn" onClick={() => go(`/card/${encodeURIComponent(h.name)}`)}>
                <div className="row-main">
                  <span className="row-name">{officialCardName(h.name)}</span>
                  <span className="row-sub">{h.setName} · <span className="mono">{h.setCode}</span></span>
                </div>
                <Rarity r={h.rarity} />
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="group">
        <h2>All cards {busy ? <span className="muted small">Searching…</span> : api ? <span className="muted small">{api.cards.length}{api.more ? '+' : ''}</span> : null}</h2>
        {q.trim().length < 2 && <Empty>Type at least two letters to search the card database.</Empty>}
        {q.trim().length >= 2 && !busy && !api?.cards.length && !printHits.length && !setHits.length && <Empty>No cards matched “{q.trim()}”.</Empty>}
        <div className="table">
          {api?.cards.map((c) => (
            <button key={c.id} className="row row-as-btn" onClick={() => go(`/card/${encodeURIComponent(c.name)}`)}>
              <div className="row-main">
                <span className="row-name">{officialCardName(c.name)}</span>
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
            onToggle={(it) => dispatch({ type: 'toggle', collectionId: it.col.id, cardId: it.card.id, rowKey: rowKey(it.card) })} />
        </section>
      )}
    </>
  );
}
