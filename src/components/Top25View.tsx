import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { resolveAndPersistPoll, type RankedPollCard } from '../lib/top25';
import { money, rarityClass } from '../lib/stats';

/** COLLECTION DATE as e.g. "Dec 19, 2026" (addedAt is stored as an ISO stamp). */
function formatPollDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
import { getCachedCardId, hydrateCachedCardIds, resolveCardArtId } from '../lib/card-art';
import { playCardFlip } from '../lib/vault-audio';
import { go } from '../lib/useHash';

function cardThumbUrl(id: number): string {
  return `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;
}

function cardFullUrl(id: number): string {
  return `https://images.ygoprodeck.com/images/cards/${id}.jpg`;
}

function MoveBadge({ item }: { item: RankedPollCard }) {
  if (item.move === 'new') return <span className="poll-move poll-move-new">NEW</span>;
  if (item.move === 'up' && item.delta) return <span className="poll-move poll-move-up">▲ +{item.delta}</span>;
  if (item.move === 'down' && item.delta) return <span className="poll-move poll-move-down">▼ -{item.delta}</span>;
  return <span className="poll-move poll-move-steady">—</span>;
}

export function Top25View() {
  const { state } = useStore();
  const [, setArtTick] = useState(0);
  const [selected, setSelected] = useState<RankedPollCard | null>(null);

  const poll = useMemo(
    () => resolveAndPersistPoll(state.data.collections),
    [state.data.collections],
  );

  useEffect(() => {
    let dead = false;
    void hydrateCachedCardIds().then(() => {
      if (!dead) setArtTick((n) => n + 1);
      const names = [...poll.top25, ...poll.alsoReceivingVotes].map((r) => r.entry.name);
      const missing = names.filter((n) => getCachedCardId(n) == null).slice(0, 12);
      if (!missing.length) return;
      void Promise.all(missing.map((n) => resolveCardArtId(n))).then(() => {
        if (!dead) setArtTick((n) => n + 1);
      });
    });
    return () => { dead = true; };
  }, [poll]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelected(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const champion = poll.top25[0] ?? null;
  const contenders = poll.top25.slice(1);

  const openDetail = (item: RankedPollCard) => {
    playCardFlip();
    setSelected(item);
  };

  const selectedCid = selected ? getCachedCardId(selected.entry.name) : null;

  return (
    <div className="top25-page vault-poll-wall">
      {/* Mounted Engraved Brass Title Plaque */}
      <div className="vault-poll-header-plaque">
        <span className="vault-poll-rivet" aria-hidden="true" />
        <h1 className="poll-title vault-poll-plaque-text">VAULT POLL TOP 25</h1>
        <span className="vault-poll-rivet" aria-hidden="true" />
      </div>

      <div className="vault-poll-summary-strip">
        <div className="vault-poll-stat">
          <span className="poll-kpi-label">TOP 25 COMBINED</span>
          <strong className="poll-kpi-val mono">{money(poll.totalTop25Value)}</strong>
        </div>
        <div className="vault-poll-stat">
          <span className="poll-kpi-label">RANKED</span>
          <strong className="poll-kpi-val mono">{poll.top25.length} / 25</strong>
        </div>
        <div className="vault-poll-stat">
          <span className="poll-kpi-label">RECEIVING VOTES</span>
          <strong className="poll-kpi-val mono">{poll.alsoReceivingVotes.length}</strong>
        </div>
      </div>

      {!champion ? (
        <section className="vault-steel-panel">
          <div className="empty">No priced owned cards yet. Mark cards owned in your sets to populate the Top 25 Poll.</div>
        </section>
      ) : (
        <>
          {/* #1 Crowned Backlit Brushed-Gold Showcase Plaque */}
          <button type="button" className="poll-champ-card vault-champ-plaque" onClick={() => openDetail(champion)}>
            <div className="vault-champ-crown" aria-hidden="true">👑</div>
            <div className="vault-champ-rank mono">#1</div>
            <div className="vault-champ-crystal">
              {getCachedCardId(champion.entry.name) ? (
                <img
                  src={cardThumbUrl(getCachedCardId(champion.entry.name)!)}
                  alt={champion.entry.name}
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <div className="poll-art-placeholder">#1</div>
              )}
            </div>
            <div className="poll-champ-name vault-champ-name">{champion.entry.name}</div>
            <div className="poll-champ-price vault-champ-price mono">{money(champion.entry.value)}</div>
            <div className="vault-champ-meta-row">
              <MoveBadge item={champion} />
              {champion.prevRank != null && <span className="poll-prev-rank">Prev #{champion.prevRank}</span>}
            </div>
          </button>

          {/* #2 - #25 Stacked Recessed Brushed-Metal Nameplate Bars */}
          <section className="poll-board vault-nameplate-stack" aria-label="Top 25 rankings">
            {contenders.map((item) => {
              const cid = getCachedCardId(item.entry.name);
              return (
                <button
                  key={item.entry.key}
                  type="button"
                  className={`poll-row vault-nameplate-bar ${item.rank <= 5 ? 'is-top5' : ''}`}
                  onClick={() => openDetail(item)}
                >
                  <div className="poll-thumb vault-crystal-thumb">
                    {cid ? (
                      <img src={cardThumbUrl(cid)} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span className="poll-thumb-fallback">#{item.rank}</span>
                    )}
                  </div>
                  <div className="poll-rank-col vault-bar-rank">
                    <span className="poll-rank-num mono">#{item.rank}</span>
                    <MoveBadge item={item} />
                  </div>
                  <div className="poll-info">
                    <div className="poll-card-name">{item.entry.name}</div>
                  </div>
                  <div className="poll-price-col">
                    <span className="poll-price mono">{money(item.entry.value)}</span>
                  </div>
                </button>
              );
            })}
          </section>

          {/* Also Receiving Votes (#26 - #30) */}
          {poll.alsoReceivingVotes.length > 0 && (
            <section className="poll-arv-section" aria-label="Also receiving votes">
              <div className="poll-arv-head">
                <span className="poll-arv-title">ALSO RECEIVING VOTES</span>
                <span className="poll-arv-sub mono">#26 – #{25 + poll.alsoReceivingVotes.length}</span>
              </div>
              <div className="poll-board vault-nameplate-stack">
                {poll.alsoReceivingVotes.map((item) => {
                  const cid = getCachedCardId(item.entry.name);
                  return (
                    <button
                      key={item.entry.key}
                      type="button"
                      className="poll-row vault-nameplate-bar is-arv"
                      onClick={() => openDetail(item)}
                    >
                      <div className="poll-thumb vault-crystal-thumb">
                        {cid ? (
                          <img src={cardThumbUrl(cid)} alt="" loading="lazy" decoding="async" />
                        ) : (
                          <span className="poll-thumb-fallback">#{item.rank}</span>
                        )}
                      </div>
                      <div className="poll-rank-col vault-bar-rank">
                        <span className="poll-rank-num mono">#{item.rank}</span>
                        <MoveBadge item={item} />
                      </div>
                      <div className="poll-info">
                        <div className="poll-card-name">{item.entry.name}</div>
                      </div>
                      <div className="poll-price-col">
                        <span className="poll-price mono">{money(item.entry.value)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* Full-Screen Obsidian & Brass Card Detail Showcase */}
      {selected && (
        <div
          className="poll-detail-fullscreen"
          role="dialog"
          aria-modal="true"
          aria-label={`${selected.entry.name} details`}
        >
          <div className="poll-detail-topbar">
            <button type="button" className="poll-detail-back" onClick={() => setSelected(null)}>
              ← Top 25
            </button>
            <div className="poll-detail-rank-pill">
              <span className="mono">#{selected.rank} IN VAULT POLL</span>
              <MoveBadge item={selected} />
            </div>
          </div>

          <div className="poll-detail-scroll">
            <div className="poll-detail-art-wrap">
              {selectedCid ? (
                <img
                  src={cardFullUrl(selectedCid)}
                  alt={selected.entry.name}
                  className="poll-detail-art"
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (!img.dataset.fallback) {
                      img.dataset.fallback = '1';
                      img.src = cardThumbUrl(selectedCid);
                    }
                  }}
                />
              ) : (
                <div className="poll-detail-art-fallback">#{selected.rank}</div>
              )}
            </div>

            <div className="poll-detail-body">
              <h2 className="poll-detail-name">{selected.entry.name}</h2>

              <div className="poll-detail-price-box">
                <div>
                  <div className="poll-detail-price-label">CURRENT VAULT VALUE</div>
                  <div className="poll-detail-price-val mono">{money(selected.entry.value)}</div>
                </div>
                {selected.entry.qty > 1 && selected.entry.unit != null && (
                  <div className="poll-detail-unit-wrap">
                    <div className="poll-detail-price-label">UNIT × QTY</div>
                    <div className="poll-detail-unit mono">{money(selected.entry.unit)} × {selected.entry.qty}</div>
                  </div>
                )}
              </div>

              <div className="poll-detail-grid">
                <div className="poll-detail-cell">
                  <span className="poll-detail-cell-label">SET / COLLECTION</span>
                  <span className="poll-detail-cell-val">{selected.entry.col.name}</span>
                </div>
                <div className="poll-detail-cell">
                  <span className="poll-detail-cell-label">CARD NUMBER</span>
                  <span className="poll-detail-cell-val mono">{selected.entry.number || '—'}</span>
                </div>
                <div className="poll-detail-cell">
                  <span className="poll-detail-cell-label">RARITY</span>
                  <span className="poll-detail-cell-val">
                    {selected.entry.rarity ? (
                      <span className={`chip ${rarityClass(selected.entry.rarity)}`}>{selected.entry.rarity}</span>
                    ) : '—'}
                  </span>
                </div>
                <div className="poll-detail-cell">
                  <span className="poll-detail-cell-label">EDITION &amp; STATUS</span>
                  <span className="poll-detail-cell-val">
                    Owned · {selected.entry.edition === '1st' ? '1st Edition' : selected.entry.edition === 'le' ? 'Limited Edition' : 'Unlimited'}
                    {selected.entry.card.condition ? ` · ${selected.entry.card.condition}` : ''}
                  </span>
                </div>
                {selected.entry.card.addedAt && (
                  <div className="poll-detail-cell">
                    <span className="poll-detail-cell-label">COLLECTION DATE</span>
                    <span className="poll-detail-cell-val mono">{formatPollDate(selected.entry.card.addedAt)}</span>
                  </div>
                )}
                {selected.prevRank != null && (
                  <div className="poll-detail-cell">
                    <span className="poll-detail-cell-label">PREVIOUS POLL RANK</span>
                    <span className="poll-detail-cell-val mono">#{selected.prevRank}</span>
                  </div>
                )}
              </div>

              <div className="poll-detail-actions">
                <button
                  type="button"
                  className="btn vault-brass-btn"
                  onClick={() => {
                    const name = selected.entry.name;
                    setSelected(null);
                    go(`/card/${encodeURIComponent(name)}`);
                  }}
                >
                  All Rarities &amp; Printings
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    const colId = selected.entry.col.id;
                    setSelected(null);
                    go(`/c/${colId}`);
                  }}
                >
                  Open in {selected.entry.col.setCode || 'Set'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
