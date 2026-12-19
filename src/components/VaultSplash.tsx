import { useEffect, useState } from 'react';
import { vaultAssetUrl } from '../lib/vault-icons';

const SPLASH_SEEN_KEY = 'cardvault-vault-splash-seen';

function shouldShowSplash(): boolean {
  try {
    if (sessionStorage.getItem(SPLASH_SEEN_KEY) === '1') return false;
  } catch { /* ignore */ }
  return true;
}

function markSplashSeen() {
  try { sessionStorage.setItem(SPLASH_SEEN_KEY, '1'); } catch { /* ignore */ }
}

export function VaultSplash({ loaded }: { loaded: boolean }) {
  const [phase, setPhase] = useState<'loading' | 'entering' | 'done'>(() => (shouldShowSplash() ? 'loading' : 'done'));
  const [minElapsed, setMinElapsed] = useState(false);

  useEffect(() => {
    if (phase === 'done') return;
    const t = window.setTimeout(() => setMinElapsed(true), 520);
    return () => window.clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'loading' || !loaded || !minElapsed) return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      markSplashSeen();
      setPhase('done');
      return;
    }
    setPhase('entering');
  }, [phase, loaded, minElapsed]);

  useEffect(() => {
    if (phase !== 'entering') return;
    const t = window.setTimeout(() => {
      markSplashSeen();
      setPhase('done');
    }, 720);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === 'done') return null;

  const skip = () => {
    markSplashSeen();
    setPhase('done');
  };

  return (
    <div
      className={`vault-splash ${phase === 'entering' ? 'is-entering' : ''}`}
      role="dialog"
      aria-label="Unlocking CardVault"
      onClick={skip}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') skip(); }}
      tabIndex={0}
    >
      <div className="vault-splash-stage">
        <img
          src={vaultAssetUrl('vault-art/buster-blader-vault-hero.webp')}
          alt="Buster Blader guarding the CardVault bank safe"
          className="vault-splash-img"
          decoding="async"
        />
        <div className="vault-splash-bloom" aria-hidden />
        <div className="vault-splash-vignette" aria-hidden />
      </div>
      <div className="vault-splash-hud">
        <div className="vault-splash-brand">CARDVAULT</div>
        <div className="vault-splash-status">
          <span className="vault-splash-dot" aria-hidden />
          {phase === 'entering' ? 'ENTERING VAULT…' : 'UNLOCKING VAULT…'}
        </div>
        <div className="vault-splash-hint">Tap anywhere to enter</div>
      </div>
    </div>
  );
}
