import { useMemo } from 'react';
import { useStore } from '../lib/useStore';
import { computeStats, money } from '../lib/stats';
import { isStartedSet } from '../lib/vault-eras';
import { VAULT_INTERIOR_BG_URL } from '../lib/vault-icons';
import { rankTopCards } from '../lib/top25';
import { useVaultAudio } from '../lib/vault-audio';
import { go } from '../lib/useHash';

function MiniSparkline({ values }: { values: number[] }) {
  const pts = values.length >= 2 ? values : values.length === 1 ? [values[0] * 0.94, values[0]] : [10, 13, 12, 16, 18, 22];
  const w = 88;
  const h = 24;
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
    <svg className="gm-sparkline" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true">
      <defs>
        <linearGradient id="vaultGmSparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f5d06c" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#f5d06c" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill="url(#vaultGmSparkFill)" />
      <polyline points={line} fill="none" stroke="#f5d06c" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.4" fill="#34d399" />
    </svg>
  );
}

export function VaultHub({ onNew, onReplayIntro }: { onNew: () => void; onReplayIntro: () => void }) {
  const { state } = useStore();
  const { enabled: audioOn, toggle: toggleAudio, playClick } = useVaultAudio();
  const hasNativeScanner = typeof window !== 'undefined' && Boolean(window.CardVaultScanner);

  const summary = useMemo(() => {
    const cols = state.data.collections;
    let startedSets = 0;
    let ownedCards = 0;
    let totalValue = 0;
    let missingStarted = 0;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      const s = computeStats(c.cards);
      ownedCards += s.owned;
      totalValue += s.ownedValue;
      if (c.kind === 'set' && isStartedSet(c)) {
        startedSets++;
        missingStarted += Math.max(0, s.total - s.owned);
      }
    }
    const binders = cols.filter((c) => c.kind === 'binder').length + state.data.trunks.length;
    const snaps = (state.data.snapshots ?? [])
      .slice(-14)
      .map((s) => s.worth)
      .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
    if (totalValue > 0 && (snaps.length === 0 || snaps[snaps.length - 1] !== totalValue)) {
      snaps.push(totalValue);
    }
    const top1 = rankTopCards(cols, 1)[0] ?? null;
    return {
      startedSets,
      totalSets: cols.filter((c) => c.kind === 'set').length,
      ownedCards,
      totalValue,
      binders,
      missingStarted,
      sparkValues: snaps,
      top1Name: top1?.name ?? null,
      top1Value: top1?.value ?? null,
    };
  }, [state.data.collections, state.data.trunks, state.data.snapshots]);

  const nav = (path: string) => {
    playClick();
    go(path);
  };

  const openScanner = () => {
    playClick();
    if (window.CardVaultScanner) {
      window.CardVaultScanner.open('', 0);
    } else {
      go('/search');
    }
  };

  return (
    <div className="vault-game-menu">
      {/* Full-bleed interior bank vault background (exact final frame of Buster Blader walk-in) */}
      <img
        src={VAULT_INTERIOR_BG_URL}
        alt="Inside the CardVault golden bank vault with Buster Blader"
        className="vault-gm-bg"
        decoding="async"
      />
      <div className="vault-gm-scrim" aria-hidden="true" />

      {/* Top compact Game HUD */}
      <header className="vault-gm-top">
        <div className="vault-gm-brand">
          <span className="vault-gm-crest" aria-hidden="true">⚔</span>
          <span className="vault-gm-title">CARDVAULT</span>
        </div>
        <div className="vault-gm-hud-right">
          <button
            type="button"
            className="vault-gm-pill"
            onClick={() => nav('/portfolio')}
            aria-label="Open Portfolio"
          >
            <strong className="mono">{money(summary.totalValue)}</strong>
            <span className="vault-gm-pill-sep">·</span>
            <span>{summary.ownedCards.toLocaleString()} cards</span>
          </button>
          <button
            type="button"
            className={`vault-gm-icon-btn ${audioOn ? 'is-on' : ''}`}
            onClick={toggleAudio}
            aria-label={audioOn ? 'Mute vault audio' : 'Enable vault audio'}
            title={audioOn ? 'Vault audio on' : 'Vault audio muted'}
          >
            {audioOn ? '🔊' : '🔇'}
          </button>
        </div>
      </header>

      {/* Center spacer lets Buster Blader & the golden vault shine through */}
      <div className="vault-gm-hero-window" aria-hidden="true" />

      {/* Main Game Menu Command Tiles (2x3 console-RPG hub layout) */}
      <section className="vault-gm-commands" aria-label="Vault Game Menu">
        <div className="vault-gm-grid">
          <button type="button" className="gm-tile gm-tile-gold" onClick={() => nav('/collections')}>
            <div className="gm-tile-head">
              <span className="gm-tile-ico" aria-hidden="true">🏛️</span>
              <span className="gm-tile-tag">ERA DRAWERS</span>
            </div>
            <div className="gm-tile-title">Collections</div>
            <div className="gm-tile-sub">{summary.startedSets} started · {summary.totalSets} sets</div>
          </button>

          <button type="button" className="gm-tile gm-tile-crimson" onClick={() => nav('/top25')}>
            <div className="gm-tile-head">
              <span className="gm-tile-ico" aria-hidden="true">🏆</span>
              <span className="gm-tile-tag">AP POLL</span>
            </div>
            <div className="gm-tile-title">Top 25</div>
            <div className="gm-tile-sub">
              {summary.top1Name ? `#1 ${summary.top1Name}` : 'Most valuable cards'}
            </div>
          </button>

          <button type="button" className="gm-tile gm-tile-emerald" onClick={() => nav('/portfolio')}>
            <div className="gm-tile-head">
              <span className="gm-tile-ico" aria-hidden="true">📈</span>
              <MiniSparkline values={summary.sparkValues} />
            </div>
            <div className="gm-tile-title">Portfolio</div>
            <div className="gm-tile-sub">Grails · Ledger · Chart</div>
          </button>

          <button type="button" className="gm-tile gm-tile-amber" onClick={() => nav('/binders')}>
            <div className="gm-tile-head">
              <span className="gm-tile-ico" aria-hidden="true">🔐</span>
              <span className="gm-tile-tag">SAFE &amp; A–Z</span>
            </div>
            <div className="gm-tile-title">Binders</div>
            <div className="gm-tile-sub">Golden Safe · {summary.binders} vols</div>
          </button>

          <button type="button" className="gm-tile gm-tile-cyan" onClick={openScanner}>
            <div className="gm-tile-head">
              <span className="gm-tile-ico" aria-hidden="true">📷</span>
              <span className="gm-tile-tag">{hasNativeScanner ? 'CAMERA' : 'LOOKUP'}</span>
            </div>
            <div className="gm-tile-title">{hasNativeScanner ? 'Scanner' : 'Quick Scan'}</div>
            <div className="gm-tile-sub">Jump straight to trunk</div>
          </button>

          <button type="button" className="gm-tile gm-tile-violet" onClick={() => nav('/shop-hunt')}>
            <div className="gm-tile-head">
              <span className="gm-tile-ico" aria-hidden="true">🎯</span>
              <span className="gm-tile-tag">CARD SHOP</span>
            </div>
            <div className="gm-tile-title">Shop Hunt</div>
            <div className="gm-tile-sub">
              {summary.missingStarted > 0 ? `${summary.missingStarted.toLocaleString()} holes under cap` : 'Missing binder holes'}
            </div>
          </button>
        </div>

        {/* Compact bottom game-menu action rail */}
        <nav className="vault-gm-dock" aria-label="Secondary vault actions">
          <button type="button" className="gm-dock-btn" onClick={() => nav('/search')}>
            <span>🔎</span><span>Search</span>
          </button>
          <button type="button" className="gm-dock-btn" onClick={() => nav('/wishlist')}>
            <span>★</span><span>Wishlists</span>
          </button>
          <button type="button" className="gm-dock-btn" onClick={() => nav('/data')}>
            <span>⚙</span><span>Settings</span>
          </button>
          <button type="button" className="gm-dock-btn" onClick={() => { playClick(); onNew(); }}>
            <span>＋</span><span>New Set</span>
          </button>
          <button type="button" className="gm-dock-btn" onClick={() => { playClick(); onReplayIntro(); }}>
            <span>▶</span><span>Intro</span>
          </button>
        </nav>
      </section>
    </div>
  );
}
