import { useState } from 'react';
import { binderStats, groupSetsByBinder, isPersonalBinder, setIsStarted, standaloneBinders, visibleNoneBinderSets } from '../lib/binders';
import { SPECIAL_BINDER_ID } from '../lib/binder-dedupe';
import { scopeCardCount } from '../lib/dashboard-order';
import { money } from '../lib/printings';
import { computeStats } from '../lib/stats';
import { go } from '../lib/useHash';
import { useStore } from '../lib/useStore';
import { Empty, Progress } from './ui';

const SPINE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];

/** Binders Wing: Golden Safe Personal Binder, Lettered A-Z Bookshelf, and Vault Binder Compartments (Trunk Vol. 1-4). */
export function BindersView() {
  const { state, dispatch } = useStore();
  const standalone = standaloneBinders(state.data.collections);
  const groups = groupSetsByBinder(state.data.collections, state.data.trunks);
  const [renaming, setRenaming] = useState('');
  const [draft, setDraft] = useState('');
  const [showAllNone, setShowAllNone] = useState(false);

  if (!state.loaded) return <div className="empty">Unlocking binders…</div>;
  if (!standalone.length && !state.data.collections.some((c) => c.kind === 'set') && !state.data.trunks.length) {
    return <Empty>No binders or sets yet. Import your sheet or open Collections, then assign a binder on a set page.</Empty>;
  }

  const personalCol = standalone.find((c) => isPersonalBinder(c));
  const azCol = standalone.find((c) => c.id === SPECIAL_BINDER_ID || /special binder|a.?z/i.test(c.name));
  const otherStandalone = standalone.filter((c) => c !== personalCol && c !== azCol);

  const saveRename = (from: string) => {
    const to = draft.trim();
    if (to && to !== from) dispatch({ type: 'renameBinder', from, to });
    setRenaming('');
    setDraft('');
  };

  return (
    <div className="vault-binders">
      <div className="vault-section-head">
        <div>
          <div className="vault-kicker">GOLDEN SAFE ALCOVE · BINDERS &amp; TRUNKS</div>
          <h1 className="title" style={{ margin: 0 }}>Binders</h1>
        </div>
        <div className="vault-section-actions">
          <button type="button" className="btn ghost small" onClick={() => go('/')}>← Vault Door</button>
          <button type="button" className="btn ghost small" onClick={() => go('/collections')}>Collections</button>
        </div>
      </div>

      {/* Featured Row: Golden Safe (Personal Binder) + Lettered Bookshelf (Special Binder A-Z) */}
      <div className="vault-featured-binders">
        {personalCol && (() => {
          const stats = computeStats(personalCol.cards);
          return (
            <button
              type="button"
              className="golden-safe-card"
              onClick={() => go(`/c/${personalCol.id}`)}
              aria-label={`Open ${personalCol.name}`}
            >
              <div className="golden-safe-dial" aria-hidden>
                <div className="golden-safe-dial-inner" />
              </div>
              <div className="golden-safe-body">
                <span className="golden-safe-kicker">GOLDEN SAFE</span>
                <h2 className="golden-safe-title">{personalCol.name}</h2>
                <p className="golden-safe-sub">
                  {stats.total.toLocaleString()} card{stats.total === 1 ? '' : 's'} secured inside
                </p>
                {/* Standing rule: Show market value, NO progress bar on Personal Binder */}
                <div className="golden-safe-value mono">{money(stats.ownedValue)}</div>
              </div>
              <span className="golden-safe-arrow" aria-hidden>→</span>
            </button>
          );
        })()}

        {azCol && (() => {
          const stats = computeStats(azCol.cards);
          return (
            <div className="az-bookshelf-card">
              <div className="az-bookshelf-head">
                <div>
                  <span className="az-kicker">LETTERED BOOKSHELF</span>
                  <h2 className="az-title">{azCol.name}</h2>
                  <p className="muted small" style={{ margin: '2px 0 0' }}>
                    {stats.owned.toLocaleString()} / {stats.total.toLocaleString()} cards · {Math.round(stats.pct)}% · <span className="mono gold-text">{money(stats.ownedValue)}</span>
                  </p>
                </div>
                <button type="button" className="btn small" onClick={() => go(`/c/${azCol.id}`)}>Open All →</button>
              </div>
              <div className="az-shelf-spines" role="group" aria-label="Jump to letter in A-Z Bookshelf">
                {SPINE_LETTERS.map((L) => (
                  <button
                    key={L}
                    type="button"
                    className="az-spine-btn"
                    onClick={() => go(`/c/${azCol.id}?letter=${L}`)}
                    title={`Open ${L} volume`}
                  >
                    {L}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}
      </div>

      {otherStandalone.length > 0 && (
        <section className="group binder-group vault-compartment">
          <div className="binder-group-head">
            <h2>Other Card Binders</h2>
          </div>
          <div className="table" style={{ marginTop: 8 }}>
            {otherStandalone.map((c) => {
              const personal = isPersonalBinder(c);
              const stats = computeStats(c.cards);
              return (
                <button type="button" className="row row-as-btn binder-set-row" key={c.id} onClick={() => go(`/c/${c.id}`)}>
                  <div className="row-main">
                    <span className="row-name">{c.name}</span>
                    <span className="row-sub">
                      <span>{stats.owned.toLocaleString()} / {stats.total.toLocaleString()} cards · {Math.round(stats.pct)}%</span>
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

      {/* Vault Binder Compartments (Trunk Vol. 1, 2, 3, 4, etc.) */}
      {groups.map((g) => {
        const stats = binderStats(g.cols);
        const groupVal = g.cols.reduce((sum, c) => sum + computeStats(c.cards).ownedValue, 0);
        const shownSets = g.none ? visibleNoneBinderSets(g.cols, showAllNone) : g.cols;
        const hiddenNone = g.none ? g.cols.length - shownSets.length : 0;
        return (
          <section key={g.none ? '__none__' : g.name} className="group binder-group vault-compartment">
            <div className="binder-group-head">
              <div>
                <span className="vault-comp-badge">{g.none ? 'UNASSIGNED' : 'VAULT COMPARTMENT'}</span>
                <h2 style={{ margin: '2px 0 0' }}>{g.title}</h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="mono gold-text small">{money(groupVal)}</span>
                {!g.none && renaming !== g.name && (
                  <button type="button" className="btn ghost small" onClick={() => { setRenaming(g.name); setDraft(g.name); }}>Rename</button>
                )}
              </div>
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
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveRename(g.name);
                    if (e.key === 'Escape') { setRenaming(''); setDraft(''); }
                  }}
                />
                <button type="button" className="btn small" onClick={() => saveRename(g.name)}>Save</button>
                <button type="button" className="btn ghost small" onClick={() => { setRenaming(''); setDraft(''); }}>Cancel</button>
              </div>
            )}

            <p className="muted small" style={{ margin: '4px 0 8px' }}>
              {g.cols.length} set{g.cols.length === 1 ? '' : 's'} · {stats.owned.toLocaleString()} / {stats.total.toLocaleString()} cards owned
            </p>

            {shownSets.length > 0 ? (
              <div className="table">
                {shownSets.map((c) => {
                  const s = computeStats(c.cards);
                  const count = scopeCardCount(c);
                  return (
                    <button type="button" className="row row-as-btn binder-set-row" key={c.id} onClick={() => go(`/c/${c.id}`)}>
                      <div className="row-main">
                        <span className="row-name">{c.name}</span>
                        <span className="row-sub">
                          {c.setCode && <span className="mono">{c.setCode}</span>}
                          <span>{s.owned} / {count} cards</span>
                          {c.pages && <span>· pages {c.pages}</span>}
                          {!setIsStarted(c) && <span className="muted">· unstarted</span>}
                        </span>
                        {count > 0 && <Progress pct={s.pct} label={`${c.name} completion`} />}
                      </div>
                      <span className="muted small mono binder-set-stat">{money(s.ownedValue)}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="muted small">No sets assigned yet.</p>
            )}

            {g.none && hiddenNone > 0 && (
              <button type="button" className="btn ghost small" style={{ marginTop: 8 }} onClick={() => setShowAllNone(true)}>
                Show {hiddenNone} unstarted set{hiddenNone === 1 ? '' : 's'}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
