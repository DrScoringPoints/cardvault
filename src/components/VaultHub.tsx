import { useMemo } from 'react';
import { useStore } from '../lib/useStore';
import { computeStats, money } from '../lib/stats';
import { isStartedSet } from '../lib/vault-eras';
import { vaultAssetUrl } from '../lib/vault-icons';
import { go } from '../lib/useHash';

function MiniSparkline({ values }: { values: number[] }) {
  const pts = values.length >= 2 ? values : values.length === 1 ? [values[0] * 0.94, values[0]] : [10, 13, 12, 16, 18, 22];
  const w = 74;
  const h = 20;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;
  const coords = pts.map((v, i) => {
    const x = (i / (pts.length - 1)) * (w - 4) + 2;
    const y = h - 3 - ((v - min) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = coords.join(' ');
  const area = `2,${h} ${line} ${(w - 2).toFixed(1)},${h}`;
  const last = coords[coords.length - 1].split(',');

  return (
    <svg className="hs-sparkline" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      <defs>
        <linearGradient id="vaultSparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f5d06c" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#f5d06c" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill="url(#vaultSparkFill)" />
      <polyline points={line} fill="none" stroke="#f5d06c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.2" fill="#34d399" />
    </svg>
  );
}

export function VaultHub({ onNew }: { onNew: () => void }) {
  const { state } = useStore();
  const hasNativeScanner = typeof window !== 'undefined' && Boolean(window.CardVaultScanner);

  const summary = useMemo(() => {
    const cols = state.data.collections;
    let startedSets = 0;
    let ownedCards = 0;
    let totalValue = 0;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.kind === 'set' && isStartedSet(c)) startedSets++;
      const s = computeStats(c.cards);
      ownedCards += s.owned;
      totalValue += s.ownedValue;
    }
    const binders = cols.filter((c) => c.kind === 'binder').length + state.data.trunks.length;
    const snaps = (state.data.snapshots ?? [])
      .slice(-14)
      .map((s) => s.worth)
      .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
    if (totalValue > 0 && (snaps.length === 0 || snaps[snaps.length - 1] !== totalValue)) {
      snaps.push(totalValue);
    }
    return {
      startedSets,
      totalSets: cols.filter((c) => c.kind === 'set').length,
      ownedCards,
      totalValue,
      binders,
      sparkValues: snaps,
    };
  }, [state.data.collections, state.data.trunks, state.data.snapshots]);

  const openScanner = () => {
    if (window.CardVaultScanner) {
      window.CardVaultScanner.open('', 0);
    } else {
      go('/search');
    }
  };

  return (
    <div className="vault-hub">
      <div className="vault-scene-wrap">
        <div className="vault-scene">
          <img
            src={vaultAssetUrl('vault-art/buster-blader-vault-hero.webp')}
            alt="Buster Blader guarding the CardVault bank vault"
            className="vault-scene-img"
            decoding="async"
          />
          <div className="vault-scene-overlay" aria-hidden />

          {/* Hotspot 1: Left Deposit Drawers -> Collections (Era Vault Drawers) */}
          <button
            type="button"
            className="vault-hotspot hs-drawers"
            onClick={() => go('/collections')}
            aria-label="Open Collections — Era Vault Drawers"
          >
            <span className="hs-beacon" aria-hidden />
            <span className="hs-badge">
              <strong>Collections</strong>
              <small>{summary.startedSets} started · {summary.totalSets} sets</small>
            </span>
          </button>

          {/* Hotspot 2: Center-Left Gold Vault Dial -> Mini Portfolio Chart & Value Analytics */}
          <button
            type="button"
            className="vault-hotspot hs-dial"
            onClick={() => go('/portfolio')}
            aria-label={`Open Portfolio Value Chart — ${money(summary.totalValue)}`}
          >
            <span className="hs-beacon hs-beacon-gold" aria-hidden />
            <span className="hs-badge hs-badge-chart">
              <span className="hs-chart-top">
                <strong>Portfolio</strong>
                <span className="mono hs-chart-val">{money(summary.totalValue)}</span>
              </span>
              <MiniSparkline values={summary.sparkValues} />
              <small>{summary.ownedCards.toLocaleString()} cards owned</small>
            </span>
          </button>

          {/* Hotspot 3: Glowing Cyan Scanner Panel -> Scanner / Search */}
          <button
            type="button"
            className="vault-hotspot hs-scanner"
            onClick={openScanner}
            aria-label={hasNativeScanner ? 'Open Card Scanner' : 'Open Card Search'}
          >
            <span className="hs-beacon hs-beacon-cyan" aria-hidden />
            <span className="hs-badge hs-badge-cyan">
              <strong>{hasNativeScanner ? 'Scanner' : 'Card Search'}</strong>
              <small>{hasNativeScanner ? 'Jump to trunk' : 'Find any card'}</small>
            </span>
          </button>

          {/* Hotspot 4: Right Golden Safe Alcove -> Binders */}
          <button
            type="button"
            className="vault-hotspot hs-safe"
            onClick={() => go('/binders')}
            aria-label="Open Binders — Golden Safe and A-Z Bookshelf"
          >
            <span className="hs-beacon hs-beacon-gold" aria-hidden />
            <span className="hs-badge">
              <strong>Binders</strong>
              <small>Golden Safe · A–Z</small>
            </span>
          </button>
        </div>
      </div>

      <aside className="vault-dock" aria-label="Vault sections">
        <div className="vault-dock-head">
          <div>
            <div className="vault-dock-kicker">BUSTER BLADER&apos;S BANK VAULT</div>
            <h1 className="vault-dock-title">Choose a Vault Wing</h1>
          </div>
          <div className="vault-dock-worth">
            <span className="muted small">Vault Worth</span>
            <strong className="mono">{money(summary.totalValue)}</strong>
          </div>
        </div>

        <div className="vault-dock-grid">
          <button type="button" className="vault-wing-btn wing-gold" onClick={() => go('/collections')}>
            <span className="wing-icon" aria-hidden>🗄️</span>
            <span className="wing-text">
              <strong>Collections</strong>
              <small>{summary.startedSets} active · Era Vault Drawers</small>
            </span>
          </button>

          <button type="button" className="vault-wing-btn wing-safe" onClick={() => go('/binders')}>
            <span className="wing-icon" aria-hidden>🔐</span>
            <span className="wing-text">
              <strong>Binders</strong>
              <small>Golden Safe · A–Z Bookshelf</small>
            </span>
          </button>

          <button type="button" className="vault-wing-btn wing-cyan" onClick={openScanner}>
            <span className="wing-icon" aria-hidden>📡</span>
            <span className="wing-text">
              <strong>{hasNativeScanner ? 'Scan Card' : 'Search Vault'}</strong>
              <small>{hasNativeScanner ? 'Scan straight into trunk' : 'Search all sets & cards'}</small>
            </span>
          </button>

          <button type="button" className="vault-wing-btn" onClick={() => go('/portfolio')}>
            <span className="wing-icon" aria-hidden>📈</span>
            <span className="wing-text">
              <strong>Portfolio</strong>
              <small>{summary.ownedCards.toLocaleString()} owned cards</small>
            </span>
          </button>

          <button type="button" className="vault-wing-btn" onClick={() => go('/wishlist')}>
            <span className="wing-icon" aria-hidden>⭐</span>
            <span className="wing-text">
              <strong>Wishlist</strong>
              <small>{(state.data.wishlist ?? []).length} tracked targets</small>
            </span>
          </button>

          <button type="button" className="vault-wing-btn" onClick={() => go('/needs')}>
            <span className="wing-icon" aria-hidden>📋</span>
            <span className="wing-text">
              <strong>Need List</strong>
              <small>Missing cards across sets</small>
            </span>
          </button>

          <button type="button" className="vault-wing-btn" onClick={() => go('/boxcheck')}>
            <span className="wing-icon" aria-hidden>📦</span>
            <span className="wing-text">
              <strong>Box Check</strong>
              <small>Pull rate &amp; value calc</small>
            </span>
          </button>

          <button type="button" className="vault-wing-btn" onClick={() => go('/data')}>
            <span className="wing-icon" aria-hidden>⚙️</span>
            <span className="wing-text">
              <strong>Import &amp; Sync</strong>
              <small>Backup, Excel &amp; GitHub</small>
            </span>
          </button>
        </div>

        <div className="vault-dock-foot">
          <button type="button" className="btn ghost small" onClick={() => go('/search')}>Global Search</button>
          <button type="button" className="btn small" onClick={onNew}>+ New Collection</button>
        </div>
      </aside>
    </div>
  );
}
