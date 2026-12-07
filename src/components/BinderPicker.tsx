import { useEffect, useState } from 'react';
import { binderNames } from '../lib/binders';
import type { Collection } from '../lib/types';
import { useStore } from '../lib/useStore';

/** Binder + pages for one set. Uses the existing trunk/pages fields, labeled Binder. */
export function BinderPicker({ col }: { col: Collection }) {
  const { state, dispatch } = useStore();
  const names = binderNames(state.data.trunks, state.data.collections);
  const current = col.trunk ?? '';
  const [mode, setMode] = useState<'pick' | 'new' | 'rename'>('pick');
  const [draft, setDraft] = useState('');
  const [pages, setPages] = useState(col.pages ?? '');

  useEffect(() => {
    setMode('pick');
    setDraft('');
    setPages(col.pages ?? '');
  }, [col.id, col.trunk, col.pages]);

  const assign = (binder: string | null, nextPages?: string | null) => {
    dispatch({ type: 'setBinder', id: col.id, binder, pages: nextPages });
  };
  const commitNew = () => {
    const name = draft.trim();
    if (!name) return;
    assign(name, pages);
    setMode('pick');
    setDraft('');
  };
  const commitRename = () => {
    const name = draft.trim();
    if (!name || !current) return;
    if (name !== current) dispatch({ type: 'renameBinder', from: current, to: name });
    setMode('pick');
    setDraft('');
  };

  return (
    <div className="binder-picker">
      <label className="binder-picker-field">
        <span>Binder</span>
        <select
          className="input"
          aria-label="Binder"
          value={mode === 'new' ? '__new__' : current}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '__new__') { setMode('new'); setDraft(''); return; }
            setMode('pick');
            assign(v || null, v ? pages : null);
          }}
        >
          <option value="">No binder</option>
          {names.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
          <option value="__new__">New binder…</option>
        </select>
      </label>
      <label className="binder-picker-field binder-picker-pages">
        <span>Pages</span>
        <input
          className="input"
          aria-label="Binder pages"
          placeholder="e.g. 12–15"
          value={pages}
          disabled={!current && mode !== 'new'}
          onChange={(e) => setPages(e.target.value)}
          onBlur={() => { if (current) assign(current, pages); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && current) { e.currentTarget.blur(); } }}
        />
      </label>
      {current && mode === 'pick' && (
        <button type="button" className="btn ghost small" onClick={() => { setMode('rename'); setDraft(current); }}>Rename</button>
      )}
      {mode === 'new' && (
        <div className="binder-picker-edit">
          <input
            className="input"
            aria-label="New binder name"
            placeholder="Binder name"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitNew(); if (e.key === 'Escape') setMode('pick'); }}
          />
          <button type="button" className="btn primary small" disabled={!draft.trim()} onClick={commitNew}>Add</button>
          <button type="button" className="btn ghost small" onClick={() => setMode('pick')}>Cancel</button>
        </div>
      )}
      {mode === 'rename' && (
        <div className="binder-picker-edit">
          <input
            className="input"
            aria-label="Rename binder"
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setMode('pick'); }}
          />
          <button type="button" className="btn primary small" disabled={!draft.trim() || draft.trim() === current} onClick={commitRename}>Save name</button>
          <button type="button" className="btn ghost small" onClick={() => setMode('pick')}>Cancel</button>
        </div>
      )}
    </div>
  );
}
