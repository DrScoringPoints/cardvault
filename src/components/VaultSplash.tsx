import { useCallback, useEffect, useRef, useState } from 'react';
import {
  VAULT_LOADER_HERO_URL,
  VAULT_CHIBI_URLS,
  VAULT_CORRIDOR_FPV_URL,
  VAULT_DRAWER_OPEN_URL,
} from '../lib/vault-art-assets';
import { vaultAssetUrl } from '../lib/vault-icons';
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

function preloadImage(src: string): Promise<void> {
  if (typeof Image === 'undefined' || !src) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(resolve, resolve);
      } else {
        resolve();
      }
    };
    img.onerror = () => resolve();
    img.src = src;
  });
}

type SplashPhase = 'loading' | 'walkin' | 'fallback' | 'done';

export function VaultSplash({
  loaded,
  listsLeft = 0,
  replayToken = 0,
}: {
  loaded: boolean;
  listsLeft?: number;
  replayToken?: number;
}) {
  const [phase, setPhase] = useState<SplashPhase>(() => (shouldShowSplash() ? 'loading' : 'done'));
  const [minElapsed, setMinElapsed] = useState(false);
  const [assetsDecoded, setAssetsDecoded] = useState(false);
  const [videoBuffered, setVideoBuffered] = useState(false);
  const [videoBroken, setVideoBroken] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [maxWaitHit, setMaxWaitHit] = useState(false);
  const [replayPending, setReplayPending] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastReplay = useRef(replayToken);

  // Explicit replay from Vault Corridor corner control
  useEffect(() => {
    if (replayToken !== lastReplay.current) {
      lastReplay.current = replayToken;
      setVideoPlaying(false);
      setReplayPending(true);
    }
  }, [replayToken]);

  // Preload & decode corridor, drawer, backdrops and chibi assets during the PLEASE WAIT buffer
  useEffect(() => {
    if (phase !== 'loading') return;
    let dead = false;
    const urls = [
      VAULT_LOADER_HERO_URL,
      VAULT_CORRIDOR_FPV_URL,
      VAULT_DRAWER_OPEN_URL,
      vaultAssetUrl('vault-art/vault-bg-binder.webp'),
      vaultAssetUrl('vault-art/vault-bg-chibi-case.webp'),
      vaultAssetUrl('vault-art/vault-bg-trophy-cabinet.webp'),
      vaultAssetUrl('vault-art/vault-bg-vault-wall.webp'),
      ...Object.values(VAULT_CHIBI_URLS),
    ];
    void Promise.all(urls.map(preloadImage)).then(() => {
      if (!dead) setAssetsDecoded(true);
    });
    const minT = window.setTimeout(() => { if (!dead) setMinElapsed(true); }, 1400);
    const maxT = window.setTimeout(() => { if (!dead) setMaxWaitHit(true); }, 6000);
    return () => {
      dead = true;
      window.clearTimeout(minT);
      window.clearTimeout(maxT);
    };
  }, [phase]);

  // Track when the walk-in video has enough buffered data (readyState >= HAVE_FUTURE_DATA)
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const check = () => {
      if (v.readyState >= 3) setVideoBuffered(true);
    };
    check();
    v.addEventListener('canplay', check);
    v.addEventListener('canplaythrough', check);
    v.addEventListener('loadeddata', check);
    v.addEventListener('progress', check);
    try { v.load(); } catch { /* ignore */ }
    return () => {
      v.removeEventListener('canplay', check);
      v.removeEventListener('canplaythrough', check);
      v.removeEventListener('loadeddata', check);
      v.removeEventListener('progress', check);
    };
  }, []);

  // Instant handoff: the last video frame already IS the corridor, so drop the splash with no fade.
  const finish = useCallback(() => {
    markSplashSeen();
    setPhase('done');
  }, []);

  const startWalk = useCallback(() => {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      markSplashSeen();
      setPhase('done');
      return;
    }
    playVaultUnlock();
    if (videoBroken) {
      setPhase('fallback');
      return;
    }
    setPhase('walkin');
  }, [videoBroken]);

  // Phase 1 (clean Buster Blader PLEASE WAIT) -> Phase 2 (real animated POV walk-in video)
  useEffect(() => {
    if (phase !== 'loading' || !minElapsed) return;
    const dataReady = loaded && assetsDecoded && listsLeft === 0;
    const videoReady = videoBuffered || videoBroken;
    if (!((dataReady && videoReady) || maxWaitHit)) return;
    startWalk();
  }, [phase, loaded, assetsDecoded, listsLeft, minElapsed, maxWaitHit, videoBuffered, videoBroken, startWalk]);

  useEffect(() => {
    if (!replayPending) return;
    setReplayPending(false);
    startWalk();
  }, [replayPending, startWalk]);

  // Play the REAL walk-in video from frame 0 to the end
  useEffect(() => {
    if (phase !== 'walkin') return;
    const v = videoRef.current;
    if (!v) {
      setPhase('fallback');
      return;
    }
    let cancelled = false;
    try {
      v.currentTime = 0;
      v.playbackRate = 1;
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => { if (!cancelled) setPhase('fallback'); });
      }
    } catch {
      setPhase('fallback');
    }
    // Safety: if the video stalls and never ends, hand off anyway.
    const safety = window.setTimeout(() => { if (!cancelled) finish(); }, 11000);
    return () => {
      cancelled = true;
      window.clearTimeout(safety);
    };
  }, [phase, finish]);

  // Clean fade fallback ONLY when <video>.play() rejects / video cannot decode
  useEffect(() => {
    if (phase !== 'fallback') return;
    const t = window.setTimeout(finish, 700);
    return () => window.clearTimeout(t);
  }, [phase, finish]);

  if (phase === 'done') return null;

  const skip = () => {
    markSplashSeen();
    setPhase('done');
  };

  const showVideo = phase === 'walkin' && videoPlaying;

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
        {/* Blurred full-bleed fill so tall phones (taller than 9:16) never crop Buster Blader or show black bars */}
        <img src={VAULT_LOADER_HERO_URL} alt="" aria-hidden="true" className="vault-splash-fill" decoding="async" />
        {/* Static first frame of the walk-in video: clean Buster Blader beside the single open vault door */}
        <img
          src={VAULT_LOADER_HERO_URL}
          alt="Buster Blader guarding the CardVault bank vault"
          className={`vault-splash-img ${showVideo ? 'is-hidden' : ''}`}
          decoding="async"
        />

        {/* REAL fully animated first-person POV walk-in video */}
        <video
          ref={videoRef}
          className={`vault-splash-video ${showVideo ? 'is-visible' : ''}`}
          src={vaultAssetUrl('vault-art/vault-walkin.mp4')}
          poster={VAULT_LOADER_HERO_URL}
          muted
          playsInline
          preload="auto"
          onPlaying={() => setVideoPlaying(true)}
          onEnded={finish}
          onError={() => {
            setVideoBroken(true);
            if (phase === 'walkin') setPhase('fallback');
          }}
        />

        {/* Fallback destination (only used if video playback is impossible) */}
        <img
          src={VAULT_CORRIDOR_FPV_URL}
          alt=""
          aria-hidden="true"
          className={`vault-splash-interior ${phase === 'fallback' ? 'is-visible' : ''}`}
          decoding="async"
        />

        {/* Sleek centered brass preload footer (zero boxes/badges/menus) */}
        <div className={`vault-splash-hud ${phase !== 'loading' ? 'is-hidden' : ''}`}>
          <div className="vault-splash-brass-text">CARD VAULT · PLEASE WAIT...</div>
          <div className="vault-splash-gold-line" aria-hidden="true">
            <span />
          </div>
        </div>
      </div>
    </div>
  );
}
