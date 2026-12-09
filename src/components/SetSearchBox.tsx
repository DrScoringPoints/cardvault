import { useEffect, useRef, useState } from 'react';
import { go } from '../lib/useHash';
import { enterCollectionMatch, searchCollections, setPath, type SetHit } from '../lib/set-search';
import type { Collection } from '../lib/types';

/** Main search bar: set-code matches first, then collections whose name has a typed word; a tap (or Enter on an unambiguous match) opens that collection. */
export function SetSearchBox({ collections, defaultValue = '' }: { collections: Collection[]; defaultValue?: string }) {
  const [q, setQ] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const hits = q.trim().length >= 3 ? searchCollections(q, collections) : [];

  useEffect(() => { setQ(defaultValue); }, [defaultValue]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('mousedown', close);
    return () => removeEventListener('mousedown', close);
  }, []);

  const openHit = (h: SetHit) => { setOpen(false); go(setPath(h)); };
  const submit = (value: string) => {
    const term = value.trim();
    if (!term) return;
    const exact = enterCollectionMatch(term, collections);
    if (exact) { openHit(exact); return; }
    go(`/search/${encodeURIComponent(term)}`);
    setOpen(false);
  };

  return (
    <div className="search-wrap" ref={wrap}>
      <input
        className="input search"
        type="search"
        placeholder="Search cards, set codes or set names…"
        aria-label="Search cards, set codes or set names"
        aria-autocomplete="list"
        aria-expanded={open && hits.length > 0}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); submit((e.target as HTMLInputElement).value); }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && hits.length > 0 && (
        <ul className="search-suggest" role="listbox" aria-label="Matching sets">
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" className="search-suggest-item" onClick={() => openHit(h)}>
                {h.setCode && <span className="mono">{h.setCode}</span>}
                <span>{h.name}</span>
                {h.via === 'contained' && <span className="muted small">in this collection</span>}
                {h.via === 'alias' && <span className="muted small">also {h.setCode}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SetHitList({ hits, heading = 'Sets' }: { hits: SetHit[]; heading?: string }) {
  if (!hits.length) return null;
  return (
    <section className="group">
      <h2>{heading}</h2>
      <div className="table">
        {hits.map((h) => (
          <button key={h.id} className="row row-as-btn" onClick={() => go(setPath(h))}>
            <div className="row-main">
              <span className="row-name">{h.name}</span>
              <span className="row-sub"><span className="mono">{h.setCode}</span>{h.via === 'contained' ? ' · folded into this collection' : h.via === 'alias' ? ' · printing of this set' : ' · set'}</span>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
