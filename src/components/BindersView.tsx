import { ExtArtImg } from './ExtArtImg';
import { extendedArtProductForRow } from '../lib/extended-art';
import { replicaReplacement } from '../lib/blgg-art';
import { useEffect, useMemo, useState } from 'react';
import { binderStats, groupSetsByBinder, isPersonalBinder, setIsStarted, standaloneBinders, visibleNoneBinderSets } from '../lib/binders';
import { SPECIAL_BINDER_ID } from '../lib/binder-dedupe';
import { money } from '../lib/printings';
import { computeStats } from '../lib/stats';
import { getCachedCardId, hydrateCachedCardIds, resolveCardArtId } from '../lib/card-art';
import { playCardFlip, playVaultClick } from '../lib/vault-audio';
import { go } from '../lib/useHash';
import { vaultAssetUrl } from '../lib/vault-icons';
import { VAULT_CHIBI_URLS } from '../lib/vault-art-assets';
import { useStore } from '../lib/useStore';
import { Progress } from './ui';
import { NewCollectionModal } from './NewCollectionModal';

const SPINE_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];

export function BindersView() {
  const { state, dispatch } = useStore();
  const standalone = standaloneBinders(state.data.collections);
  const groups = groupSetsByBinder(state.data.collections, state.data.trunks);
  const [renaming, setRenaming] = useState('');
  const [draft, setDraft] = useState('');
  const [showAllNone, setShowAllNone] = useState(false);
  const [activeTab, setActiveTab] = useState<'personal' | 'az' | 'trunks'>('personal');
  // vc65 (Devin, Dec 25: "Doesnt look like I can create binders anymore"): make a new binder from the Binders page.
  const [newOpen, setNewOpen] = useState(false);
  const [binderPage, setBinderPage] = useState(0);
  const [, setArtTick] = useState(0);

  const personalCol = standalone.find((c) => isPersonalBinder(c)) ?? standalone[0] ?? null;
  const azCol = standalone.find((c) => c.id === SPECIAL_BINDER_ID || /special binder|a.?z/i.test(c.name)) ?? null;
  // vc65: binders made with New Binder are custom collections; list them here so they can be found again.
  const customBinders = state.data.collections.filter((c) => c.kind === 'custom');
  const otherStandalone = [...standalone.filter((c) => c !== personalCol && c !== azCol), ...customBinders];

  // Cards for the live 9-pocket stitched-leather binder desk view
  const deskCollection = activeTab === 'az' && azCol ? azCol : personalCol;
  const totalPages = Math.max(1, Math.ceil((deskCollection?.cards.length ?? 0) / 9));
  const safePage = Math.min(binderPage, totalPages - 1);
  const pageCards = useMemo(() => {
    const src = deskCollection?.cards ?? [];
    const slice = src.slice(safePage * 9, safePage * 9 + 9);
    return Array.from({ length: 9 }, (_, i) => slice[i] ?? null);
  }, [deskCollection, safePage]);

  useEffect(() => {
    let dead = false;
    void hydrateCachedCardIds().then(() => {
      if (!dead) setArtTick((n) => n + 1);
      const missing = pageCards
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => c.name)
        .filter((n) => getCachedCardId(n) == null);
      if (!missing.length) return;
      void Promise.all(missing.map((n) => resolveCardArtId(n))).then(() => {
        if (!dead) setArtTick((n) => n + 1);
      });
    });
    return () => { dead = true; };
  }, [pageCards]);

  if (!state.loaded) return <div className="empty">Unlocking binders…</div>;
  const nothingYet = !standalone.length && !state.data.collections.some((c) => c.kind === 'set') && !state.data.trunks.length;

  const saveRename = (from: string) => {
    const to = draft.trim();
    if (to && to !== from) dispatch({ type: 'renameBinder', from, to });
    setRenaming('');
    setDraft('');
  };

  const personalStats = personalCol ? computeStats(personalCol.cards) : null;

  return (
    <div className="vault-binders-desk vault-folder-enter">
      {/* Engraved Brass Top Selector Tabs */}
      <div className="vault-brass-tabs" role="tablist" aria-label="Vault Binders">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'personal'}
          className={`vault-brass-tab ${activeTab === 'personal' ? 'is-active' : ''}`}
          onClick={() => { playVaultClick(); setActiveTab('personal'); setBinderPage(0); }}
        >
          GOLDEN SAFE
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'az'}
          className={`vault-brass-tab ${activeTab === 'az' ? 'is-active' : ''}`}
          onClick={() => { playVaultClick(); setActiveTab('az'); setBinderPage(0); }}
        >
          A–Z SHELF
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'trunks'}
          className={`vault-brass-tab ${activeTab === 'trunks' ? 'is-active' : ''}`}
          onClick={() => { playVaultClick(); setActiveTab('trunks'); }}
        >
          TRUNKS
        </button>
      </div>

      {/* Open Stitched-Leather 9-Pocket Binder on the Illuminated Vault Desk */}
      {activeTab === 'personal' && (
        <section className="vault-leather-desk-wrap" aria-label="Personal Binder 9-Pocket Page">
          {/* Standing rule: Show market value, NO progress bar on Personal Binder */}
          <div className="vault-binder-value-plaque">
            {/* vc40: Personal Binder gold book icon (Devin 4:02 PM CT: "You can lock those in") */}
            <img className="vault-binder-entry-icon" src={VAULT_CHIBI_URLS.PERSONAL_BINDER} alt="" aria-hidden="true" decoding="async" />
            <span className="vault-binder-value-name">{personalCol?.name ?? 'Personal Binder'}</span>
            <span className="vault-desk-val mono">{money(personalStats?.ownedValue ?? 0)}</span>
            {personalCol && (
              <button
                type="button"
                className="vault-brass-mini"
                onClick={() => { playCardFlip(); go(`/c/${personalCol.id}`); }}
              >
                Open Full →
              </button>
            )}
          </div>
          {nothingYet && (
            <div className="vault-binder-empty-note">No cards yet · import your sheet in Settings</div>
          )}

          <div className="vault-leather-binder vault-leather-binder-photo">
            <img
              className="vault-binder-photo-bg"
              src={vaultAssetUrl('vault-art/vault-bg-binder.webp')}
              alt=""
              aria-hidden="true"
              decoding="async"
            />
            {/* Real cards sit inside the 3x3 clear sleeves printed on the leather binder */}
            <div className="vault-nine-pocket-page vault-nine-pocket-photo">
              {pageCards.map((card, i) => {
                if (!card) {
                  return (
                    <div key={`empty-${safePage}-${i}`} className="vault-pocket-slot is-empty" aria-label={`Empty pocket ${i + 1}`}>
                      <div className="vault-pocket-emboss" aria-hidden="true" />
                    </div>
                  );
                }
                const cid = getCachedCardId(card.name);
                return (
                  <button
                    key={card.id}
                    type="button"
                    className={`vault-pocket-slot ${card.owned ? 'is-owned' : 'is-missing'}`}
                    onClick={() => { playCardFlip(); go(`/card/${encodeURIComponent(card.name)}`); }}
                    aria-label={card.name}
                  >
                    {cid || extendedArtProductForRow(card) ? (
                      <ExtArtImg
                        productId={extendedArtProductForRow(card) ?? replicaReplacement(cid ?? undefined)}
                        small
                        fallback={cid ? `https://images.ygoprodeck.com/images/cards_small/${cid}.jpg` : null}
                        alt={card.name}
                        className="vault-pocket-card-img"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <span className="vault-pocket-fallback">{card.name}</span>
                    )}
                    {card.price != null && card.price > 0 && (
                      <span className="vault-pocket-price mono">{money(card.price)}</span>
                    )}
                  </button>
                );
              })}
            </div>
          {/* Tactile Engraved Brass Page-Turn Controls on the Brushed-Steel Desk Lip */}
          <div className="vault-binder-desk-lip">
            <button
              type="button"
              className="vault-brass-arrow-btn"
              disabled={safePage <= 0}
              onClick={() => { playCardFlip(); setBinderPage((p) => Math.max(0, p - 1)); }}
              aria-label="Previous binder page"
            >
              ←
            </button>
            <span className="vault-desk-page-label mono">
              PAGE {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              className="vault-brass-arrow-btn"
              disabled={safePage >= totalPages - 1}
              onClick={() => { playCardFlip(); setBinderPage((p) => Math.min(totalPages - 1, p + 1)); }}
              aria-label="Next binder page"
            >
              →
            </button>
          </div>
          </div>
        </section>
      )}

      {/* A-Z Bookshelf Tab */}
      {activeTab === 'az' && (
        <section className="vault-steel-panel">
          {azCol ? (() => {
            const stats = computeStats(azCol.cards);
            return (
              <>
                <div className="az-bookshelf-head">
                  {/* vc40: A-Z bookshelf icon (Devin 4:02 PM CT: "You can lock those in") */}
                  <img className="vault-binder-entry-icon az-entry-icon" src={VAULT_CHIBI_URLS.ATOZ} alt="" aria-hidden="true" decoding="async" />
                  <div className="az-bookshelf-head-text">
                    <span className="vault-kicker">LETTERED BOOKSHELF</span>
                    <h2 className="az-title">{azCol.name}</h2>
                    <p className="muted small" style={{ margin: '2px 0 0' }}>
                      {stats.owned.toLocaleString()} / {stats.total.toLocaleString()} cards · {Math.round(stats.pct)}% · <span className="mono gold-text">{money(stats.ownedValue)}</span>
                    </p>
                  </div>
                  <button type="button" className="btn vault-brass-btn small" onClick={() => { playCardFlip(); go(`/c/${azCol.id}`); }}>Open All →</button>
                </div>
                <div className="az-shelf-spines" role="group" aria-label="Jump to letter in A-Z Bookshelf">
                  {SPINE_LETTERS.map((L) => (
                    <button
                      key={L}
                      type="button"
                      className="az-spine-btn"
                      onClick={() => { playCardFlip(); go(`/c/${azCol.id}?letter=${L}`); }}
                      title={`Open ${L} volume`}
                    >
                      {L}
                    </button>
                  ))}
                </div>
              </>
            );
          })() : (
            <div className="empty">No A–Z Special Binder yet.</div>
          )}
        </section>
      )}

      {/* Trunks & Other Binders Tab */}
      {activeTab === 'trunks' && (
        <section className="vault-trunks-stack">
          <button type="button" className="btn vault-brass-btn vault-new-binder-big" onClick={() => { playVaultClick(); setNewOpen(true); }}>＋ New Binder</button>
          {otherStandalone.length > 0 && (
            <div className="vault-steel-panel">
              <div className="vault-kicker">CUSTOM BINDERS</div>
              <div className="vault-trunk-list">
                {otherStandalone.map((c) => {
                  const stats = computeStats(c.cards);
                  const personal = isPersonalBinder(c);
                  return (
                    <button key={c.id} type="button" className="vault-trunk-row" onClick={() => { playCardFlip(); go(`/c/${c.id}`); }}>
                      <span>{c.name}</span>
                      <span className="mono gold-text">{stats.owned}/{stats.total} · {money(stats.ownedValue)}</span>
                      {!personal && stats.total > 0 && <Progress pct={stats.pct} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {groups.map((g) => {
            const st = binderStats(g.cols);
            const shownSets = g.none
              ? visibleNoneBinderSets(g.cols, showAllNone)
              : g.cols;
            const startedCount = g.cols.filter(setIsStarted).length;
            return (
              <div key={g.none ? '__none__' : g.name} className="vault-steel-panel">
                <div className="vault-trunk-head">
                  <div>
                    <div className="vault-kicker">{!g.none ? 'VAULT TRUNK COMPARTMENT' : 'UNASSIGNED SETS'}</div>
                    {renaming === g.name ? (
                      <div className="filters" style={{ marginTop: 4 }}>
                        <input className="input" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="New binder name" />
                        <button type="button" className="btn small" onClick={() => saveRename(g.name)}>Save</button>
                        <button type="button" className="btn ghost small" onClick={() => setRenaming('')}>Cancel</button>
                      </div>
                    ) : (
                      <h2 style={{ margin: '2px 0 0' }}>{g.title}</h2>
                    )}
                    <div className="muted small mono" style={{ marginTop: 2 }}>
                      {st.sets} sets · {st.owned}/{st.total} cards · {Math.round(st.pct)}%
                    </div>
                  </div>
                  {!g.none && renaming !== g.name && (
                    <button type="button" className="vault-brass-mini" onClick={() => { setRenaming(g.name!); setDraft(g.name!); }}>Rename</button>
                  )}
                </div>
                <div className="vault-trunk-list">
                  {shownSets.map((c) => {
                    const cs = computeStats(c.cards);
                    return (
                      <button key={c.id} type="button" className="vault-trunk-row" onClick={() => { playCardFlip(); go(`/c/${c.id}`); }}>
                        <span>{c.name}</span>
                        <span className="mono gold-text">{cs.owned}/{cs.total}</span>
                      </button>
                    );
                  })}
                </div>
                {g.none && g.cols.length > startedCount && (
                  <button type="button" className="vault-brass-mini" style={{ marginTop: 10 }} onClick={() => setShowAllNone((v) => !v)}>
                    {showAllNone ? 'Show started only' : `Show all ${g.cols.length} unassigned sets`}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      )}
      {newOpen && <NewCollectionModal onClose={() => setNewOpen(false)} />}
    </div>
  );
}
