import { useState } from 'react';
import { binderStats, groupSetsByBinder, isPersonalBinder, setIsStarted, standaloneBinders, visibleNoneBinderSets } from '../lib/binders';
import { scopeCardCount } from '../lib/dashboard-order';
import { money } from '../lib/printings';
import { computeStats } from '../lib/stats';
import { go } from '../lib/useHash';
import { useStore } from '../lib/useStore';
import { Empty, Progress } from './ui';

/** Lists standalone binders (Personal Binder, Special Binder A-Z) and set binders. */
export function BindersView() {
  const { state, dispatch } = useStore();
  const standalone = standaloneBinders(state.data.collections);
  const groups = groupSetsByBinder(state.data.collections, state.data.trunks);
  const [renaming, setRenaming] = useState('');
  const [draft, setDraft] = useState('');
  const [showAllNone, setShowAllNone] = useState(false);

  if (!state.loaded) return <div className="empty">Loading…</div>;
  if (!standalone.length && !state.data.collections.some((c) => c.kind === 'set') && !state.data.trunks.length) {
    return <Empty>No binders or sets yet. Import your sheet or open Collections, then assign a binder on a set page.</Empty>;
  }

  const saveRename = (from: string) => {
    const to = draft.trim();
    if (to && to !== from) dispatch({ type: 'renameBinder', from, to });
    setRenaming('');
    setDraft('');
  };

  return (
    <>
      <h1 className="title">Binders</h1>
      <p className="muted small">Your standalone binders and sets grouped by the binder they belong to. Assign or change a binder on a set page.</p>

      {standalone.length > 0 && (
        <section className="group binder-group">
          <div className="binder-group-head">
            <h2>Card binders</h2>
          </div>
          <div className="table" style={{ marginTop: 8 }}>
            {standalone.map((c) => {
              const personal = isPersonalBinder(c);
              const stats = computeStats(c.cards);
              return (
                <button type="button" className="row row-as-btn binder-set-row" key={c.id} onClick={() => go(`/c/${c.id}`)}>
                  <div className="row-main">
                    <span className="row-name">{c.name}</span>
                    <span className="row-sub">
                      {personal
                        ? <span>{stats.total.toLocaleString()} card{stats.total === 1 ? '' : 's'}</span>
                        : <span>{stats.owned.toLocaleString()} / {stats.total.toLocaleString()} cards · {Math.round(stats.pct)}%</span>}
                      {c.pages ? <span> · pages {c.pages}</span> : null}
                    </span>
                    {!personal && stats.total > 0 && <Progress pct={stats.pct} label={`${c.name} completion`} />}
                  </div>
                  <span className="muted small mono binder-set-stat">{money(stats.ownedValue)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {groups.map((g) => {
        return (
          <section key={g.none ? '__none__' : g.name} className="group binder-group">
            <div className="binder-group-head">
              <h2>{g.title}</h2>
              {!g.none && renaming !== g.name && (
                <button type="button" className="btn ghost small" onClick={() => { setRenaming(g.name); setDraft(g.name); }}>Rename</button>
              )}
            </div>
            {g.description && <p className="muted small">{g.description}</p>}
            {!g.none && renaming === g.name && (
              <div className="binder-picker-edit" style={{ margin: '6px 0 10px' }}>
                <input
                  className="input"
                  aria-label={`Rename ${g.name}`}
                  value={draft}
                  autoFocus
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveRename(g.name); if (e.key === 'Escape') setRenaming(''); }}
                />
                <button type="button" className="btn primary small" disabled={!draft.trim() || draft.trim() === g.name} onClick={() => saveRename(g.name)}>Save name</button>
                <button type="button" className="btn ghost small" onClick={() => setRenaming('')}>Cancel</button>
              </div>
            )}
            {(() => {
              const listed = g.none ? visibleNoneBinderSets(g.cols, showAllNone) : g.cols;
              const started = g.cols.filter(setIsStarted);
              const hidden = g.none ? g.cols.length - started.length : 0;
              const listStats = binderStats(g.none && !showAllNone ? started : g.cols);
              return (
                <>
            <p className="muted small">
              {listStats.sets === 0 && !(g.none && hidden) ? 'No sets in this binder yet.' : (
                <>{g.none && !showAllNone ? `${started.length} started set${started.length === 1 ? '' : 's'}` : `${listStats.sets} set${listStats.sets === 1 ? '' : 's'}`} · {listStats.owned.toLocaleString()} / {listStats.total.toLocaleString()} cards</>
              )}
              {g.none && hidden > 0 && !showAllNone ? ` · ${hidden} official set${hidden === 1 ? '' : 's'} not started` : ''}
            </p>
            {listStats.sets > 0 && <Progress pct={listStats.pct} label={`${g.title} completion`} />}
            {g.none && hidden > 0 && (
              <div style={{ margin: '6px 0 8px' }}>
                <button type="button" className="btn ghost small" onClick={() => setShowAllNone(!showAllNone)}>
                  {showAllNone ? 'Show started only' : `Show all ${g.cols.length} sets`}
                </button>
              </div>
            )}
            {listed.length > 0 && (
              <div className="table" style={{ marginTop: 8 }}>
                {listed.map((c) => {
                  const total = scopeCardCount(c) || c.cards.length;
                  const owned = c.cards.filter((x) => x.owned).length;
                  const pct = total ? (owned / total) * 100 : 0;
                  return (
                    <button type="button" className="row row-as-btn binder-set-row" key={c.id} onClick={() => go(`/c/${c.id}`)}>
                      <div className="row-main">
                        <span className="row-name">{c.name}</span>
                        <span className="row-sub">
                          {c.setCode ? <span className="mono">{c.setCode}</span> : null}
                          {c.pages ? <span>pages {c.pages}</span> : null}
                        </span>
                      </div>
                      <span className="muted small mono binder-set-stat">{owned}/{total} · {Math.round(pct)}%</span>
                    </button>
                  );
                })}
              </div>
            )}
                </>
              );
            })()}
          </section>
        );
      })}
    </>
  );
}
