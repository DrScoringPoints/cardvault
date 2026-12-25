import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { resolveAndPersistPoll, type RankedPollCard } from '../lib/top25';
import { money } from '../lib/stats';

import { getCachedCardId, hydrateCachedCardIds, resolveCardArtId } from '../lib/card-art';
import { playCardFlip } from '../lib/vault-audio';
import { go } from '../lib/useHash';
import { cardPagePath } from '../lib/card-page-path';
import { ExtArtImg } from './ExtArtImg';
import { extendedArtProductForRow } from '../lib/extended-art';
import { replicaReplacement } from '../lib/blgg-art';

function cardThumbUrl(id: number): string {
  return `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;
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


  const champion = poll.top25[0] ?? null;
  const contenders = poll.top25.slice(1);

  // vc55 (Devin: "anytime I click on a card to link to the card page"): a poll card opens its Card Page on that printing.
  const openDetail = (item: RankedPollCard) => {
    playCardFlip();
    go(cardPagePath(item.entry.name, item.entry.number, item.entry.rarity));
  };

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
              {getCachedCardId(champion.entry.name) || extendedArtProductForRow(champion.entry) ? (
                <ExtArtImg
                  productId={extendedArtProductForRow(champion.entry) ?? replicaReplacement(getCachedCardId(champion.entry.name) ?? undefined)}
                  small
                  fallback={getCachedCardId(champion.entry.name) ? cardThumbUrl(getCachedCardId(champion.entry.name)!) : null}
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
                    {cid || extendedArtProductForRow(item.entry) ? (
                      <ExtArtImg productId={extendedArtProductForRow(item.entry) ?? replicaReplacement(cid ?? undefined)} small fallback={cid ? cardThumbUrl(cid) : null} alt="" loading="lazy" decoding="async" />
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
                        {cid || extendedArtProductForRow(item.entry) ? (
                          <ExtArtImg productId={extendedArtProductForRow(item.entry) ?? replicaReplacement(cid ?? undefined)} small fallback={cid ? cardThumbUrl(cid) : null} alt="" loading="lazy" decoding="async" />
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

    </div>
  );
}
