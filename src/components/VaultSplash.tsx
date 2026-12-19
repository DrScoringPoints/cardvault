import { useCallback, useEffect, useRef, useState } from 'react';
import { BUSTER_BLADER_HERO_URL, VAULT_INTERIOR_BG_URL, vaultAssetUrl } from '../lib/vault-icons';
import { playVaultUnlock } from '../lib/vault-audio';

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

type SplashPhase = 'loading' | 'walkin' | 'fading' | 'done';

export function VaultSplash({ loaded, replayToken = 0 }: { loaded: boolean; replayToken?: number }) {
  const [phase, setPhase] = useState<SplashPhase>(() => (shouldShowSplash() ? 'loading' : 'done'));
  const [minElapsed, setMinElapsed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastReplay = useRef(replayToken);

  // Allow explicit replay from the Vault Game Menu
  useEffect(() => {
    if (replayToken !== lastReplay.current) {
      lastReplay.current = replayToken;
      setVideoReady(false);
      setMinElapsed(true);
      setPhase('walkin');
    }
  }, [replayToken]);

  // Brief shimmer so Buster Blader loading frame is visible before walking in
  useEffect(() => {
    if (phase !== 'loading') return;
    const t = window.setTimeout(() => setMinElapsed(true), 460);
    return () => window.clearTimeout(t);
  }, [phase]);

  const finish = useCallback(() => {
    markSplashSeen();
    setPhase((p) => (p === 'done' || p === 'fading' ? p : 'fading'));
  }, []);

  useEffect(() => {
    if (phase !== 'fading') return;
    const t = window.setTimeout(() => setPhase('done'), 380);
    return () => window.clearTimeout(t);
  }, [phase]);

  // Transition Phase 1 (loading) -> Phase 2 (walkin video) once data is loaded
  useEffect(() => {
    if (phase !== 'loading' || !loaded || !minElapsed) return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      markSplashSeen();
      setPhase('done');
      return;
    }
    playVaultUnlock();
    setPhase('walkin');
  }, [phase, loaded, minElapsed]);

  // Trigger video playback cleanly in walkin phase + safety timeout so splash can never hang
  useEffect(() => {
    if (phase !== 'walkin') return;
    const v = videoRef.current;
    if (v) {
      try {
        v.currentTime = 0;
        const p = v.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            // If browser blocks autoplay, finish cleanly after brief CSS push-in
            window.setTimeout(finish, 850);
          });
        }
      } catch {
        window.setTimeout(finish, 850);
      }
    }
    const safety = window.setTimeout(finish, 5200);
    return () => window.clearTimeout(safety);
  }, [phase, finish]);

  if (phase === 'done') return null;

  const skip = () => {
    markSplashSeen();
    setPhase('done');
  };

  return (
    <div
      className={`vault-splash phase-${phase}`}
      role="dialog"
      aria-label="Entering CardVault"
      onClick={skip}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') skip(); }}
      tabIndex={0}
    >
      <div className="vault-splash-stage">
        {/* Phase 1: Buster Blader guarding the vault door */}
        <img
          src={BUSTER_BLADER_HERO_URL}
          alt="Buster Blader guarding the CardVault bank vault"
          className={`vault-splash-img ${phase === 'walkin' && videoReady ? 'is-hidden' : ''}`}
          decoding="async"
        />

        {/* Phase 2: Real camera-follow walk-in animation following Buster Blader inside the vault */}
        <video
          ref={videoRef}
          className={`vault-splash-video ${phase === 'walkin' || phase === 'fading' ? 'is-active' : ''}`}
          src={vaultAssetUrl('vault-art/vault-walkin.mp4')}
          poster={BUSTER_BLADER_HERO_URL}
          muted
          playsInline
          preload="auto"
          onCanPlay={() => setVideoReady(true)}
          onPlaying={() => setVideoReady(true)}
          onEnded={finish}
          onError={() => window.setTimeout(finish, 600)}
        />

        {/* Preload interior frame silently so the crossfade to Game Menu has 0ms flash */}
        <img src={VAULT_INTERIOR_BG_URL} alt="" className="vault-splash-preload" aria-hidden="true" />

        <div className="vault-splash-vignette" aria-hidden />
      </div>

      <div className="vault-splash-hud">
        <div className="vault-splash-brand">CARDVAULT</div>
        <div className="vault-splash-status">
          <span className="vault-splash-dot" aria-hidden />
          {phase === 'loading' ? 'UNLOCKING VAULT…' : 'ENTERING VAULT…'}
        </div>
        <div className="vault-splash-hint">Tap anywhere to skip</div>
      </div>
    </div>
  );
}
