import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { resolveAndPersistPoll, type RankedPollCard } from '../lib/top25';
import { money, rarityClass } from '../lib/stats';
import { getCachedCardId, hydrateCachedCardIds, resolveCardArtId } from '../lib/card-art';
import { playCardFlip } from '../lib/vault-audio';
import { go } from '../lib/useHash';

function cardThumbUrl(id: number): string {
  return `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;
}

function MoveBadge({ item }: { item: RankedPollCard }) {
  if (item.move === 'new') {
    return <span className="poll-move poll-move-new">NEW</span>;
  }
  if (item.move === 'up' && item.delta) {
    return <span className="poll-move poll-move-up">▲ +{item.delta}</span>;
  }
  if (item.move === 'down' && item.delta) {
    return <span className="poll-move poll-move-down">▼ -{item.delta}</span>;
  }
  return <span className="poll-move poll-move-steady">—</span>;
}

export function Top25View() {
  const { state } = useStore();
  const [, setArtTick] = useState(0);

  const poll = useMemo(
    () => resolveAndPersistPoll(state.data.collections),
    [state.data.collections],
  );

  // Hydrate cached card IDs and lazily resolve thumbnails for Top 30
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
  const pollDate = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  const openCard = (item: RankedPollCard) => {
    playCardFlip();
    go(`/card/${encodeURIComponent(item.entry.name)}`);
  };

  return (
    <div className="top25-page">
      {/* CFB AP Poll Scoreboard Header */}
      <section className="poll-header-card">
        <div className="poll-header-top">
          <div className="poll-badge-pill">AP VAULT POLL</div>
          <span className="poll-date">{pollDate}</span>
        </div>
        <h1 className="poll-title">CFB Top 25 Most Valuable</h1>
        <p className="poll-sub">
          Your top 25 highest-value owned cards ranked like a Saturday college football poll.
        </p>
        <div className="poll-kpi-row">
          <div className="poll-kpi">
            <span className="poll-kpi-label">TOP 25 COMBINED</span>
            <strong className="poll-kpi-val mono">{money(poll.totalTop25Value)}</strong>
          </div>
          <div className="poll-kpi">
            <span className="poll-kpi-label">RANKED CARDS</span>
            <strong className="poll-kpi-val mono">{poll.top25.length} / 25</strong>
          </div>
          <div className="poll-kpi">
            <span className="poll-kpi-label">RECEIVING VOTES</span>
            <strong className="poll-kpi-val mono">{poll.alsoReceivingVotes.length}</strong>
          </div>
        </div>
      </section>

      {!champion ? (
        <section className="panel">
          <div className="empty">No priced owned cards yet. Mark cards owned in your sets to populate the Top 25 Poll.</div>
        </section>
      ) : (
        <>
          {/* #1 Championship Banner Card */}
          <button type="button" className="poll-champ-card" onClick={() => openCard(champion)}>
            <div className="poll-champ-ribbon">
              <span className="poll-champ-crown" aria-hidden="true">👑</span>
              <span>#1 IN THE VAULT POLL</span>
              <MoveBadge item={champion} />
            </div>
            <div className="poll-champ-body">
              <div className="poll-champ-art">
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
              <div className="poll-champ-info">
                <div className="poll-champ-name">{champion.entry.name}</div>
                <div className="poll-champ-meta">
                  <span className="mono">{champion.entry.number}</span>
                  {champion.entry.rarity && (
                    <span className={`chip ${rarityClass(champion.entry.rarity)}`}>{champion.entry.rarity}</span>
                  )}
                  {champion.entry.edition === '1st' && <span className="chip">1st Ed</span>}
                  {champion.entry.edition === 'le' && <span className="chip">Limited</span>}
                  {champion.entry.qty > 1 && <span className="chip">×{champion.entry.qty}</span>}
                </div>
                <div className="poll-champ-col">{champion.entry.col.name}</div>
                <div className="poll-champ-price-row">
                  <span className="poll-champ-price mono">{money(champion.entry.value)}</span>
                  {champion.prevRank != null && (
                    <span className="poll-prev-rank">Prev: #{champion.prevRank}</span>
                  )}
                </div>
              </div>
            </div>
          </button>

          {/* #2 - #25 Scoreboard Rows */}
          <section className="poll-board" aria-label="Top 25 rankings">
            {contenders.map((item) => {
              const cid = getCachedCardId(item.entry.name);
              const isTop5 = item.rank <= 5;
              const isTop10 = item.rank <= 10;
              return (
                <button
                  key={item.entry.key}
                  type="button"
                  className={`poll-row ${isTop5 ? 'is-top5' : isTop10 ? 'is-top10' : ''}`}
                  onClick={() => openCard(item)}
                >
                  <div className="poll-rank-col">
                    <span className="poll-rank-num mono">{item.rank}</span>
                    <MoveBadge item={item} />
                  </div>
                  <div className="poll-thumb">
                    {cid ? (
                      <img src={cardThumbUrl(cid)} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span className="poll-thumb-fallback">#{item.rank}</span>
                    )}
                  </div>
                  <div className="poll-info">
                    <div className="poll-card-name">{item.entry.name}</div>
                    <div className="poll-card-meta">
                      <span className="mono">{item.entry.number}</span>
                      {item.entry.rarity && <span>· {item.entry.rarity}</span>}
                      {item.entry.edition === '1st' && <span>· 1st</span>}
                      {item.entry.qty > 1 && <span>· ×{item.entry.qty}</span>}
                    </div>
                    <div className="poll-card-col">
                      {item.entry.col.name}
                      {item.prevRank != null ? ` · Prev: #${item.prevRank}` : ''}
                    </div>
                  </div>
                  <div className="poll-val-col">
                    <span className="poll-val mono">{money(item.entry.value)}</span>
                  </div>
                </button>
              );
            })}
          </section>

          {/* Also Receiving Votes (#26 - #30) */}
          {poll.alsoReceivingVotes.length > 0 && (
            <section className="poll-arv-card" aria-label="Also receiving votes">
              <h2 className="poll-arv-title">Also Receiving Votes (#26–#{25 + poll.alsoReceivingVotes.length})</h2>
              <div className="poll-arv-list">
                {poll.alsoReceivingVotes.map((item) => (
                  <button
                    key={item.entry.key}
                    type="button"
                    className="poll-arv-pill"
                    onClick={() => openCard(item)}
                  >
                    <span className="poll-arv-rank mono">#{item.rank}</span>
                    <span className="poll-arv-name">{item.entry.name}</span>
                    <span className="poll-arv-val mono">{money(item.entry.value)}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
