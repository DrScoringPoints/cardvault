import { useCallback, useEffect, useState } from 'react';
import { vaultAssetUrl } from './vault-icons';
import { CARD_FLIP_SFX_URL, VAULT_UNLOCK_SFX_URL } from './vault-audio-assets';

const AUDIO_KEY = 'cardvault_vault_audio';

let audioEnabled = false;
try {
  audioEnabled = localStorage.getItem(AUDIO_KEY) === 'on';
} catch { /* ignore */ }

const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;
let bgmEl: HTMLAudioElement | null = null;
let bgmMissing = false;
let unlockPool: HTMLAudioElement[] = [];
let flipPool: HTMLAudioElement[] = [];
let unlockIdx = 0;
let flipIdx = 0;
let sfxFallbackOnly = false;
let gestureHooked = false;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) {
      try { ctx = new AC(); } catch { return null; }
    }
  }
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

function ensureSfxPools() {
  if (typeof window === 'undefined' || typeof Audio === 'undefined' || sfxFallbackOnly) return;
  if (!unlockPool.length) {
    unlockPool = [0, 1].map(() => {
      const a = new Audio(VAULT_UNLOCK_SFX_URL);
      a.preload = 'auto';
      a.volume = 0.65;
      a.addEventListener('error', () => { sfxFallbackOnly = true; });
      return a;
    });
  }
  if (!flipPool.length) {
    flipPool = [0, 1, 2].map(() => {
      const a = new Audio(CARD_FLIP_SFX_URL);
      a.preload = 'auto';
      a.volume = 0.55;
      a.addEventListener('error', () => { sfxFallbackOnly = true; });
      return a;
    });
  }
}

function syncBgm() {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  if (!audioEnabled) {
    if (bgmEl) {
      try { bgmEl.pause(); } catch { /* ignore */ }
    }
    return;
  }
  if (bgmMissing) return;
  if (!bgmEl) {
    const el = new Audio(vaultAssetUrl('vault-audio/vault-bgm.ogg'));
    el.loop = true;
    el.preload = 'auto';
    el.volume = 0.32;
    el.addEventListener('error', () => { bgmMissing = true; });
    bgmEl = el;
  }
  void bgmEl.play().catch(() => {
    // Autoplay blocked until first user gesture; hook once to start cleanly on next tap.
    if (!gestureHooked) {
      gestureHooked = true;
      const resume = () => {
        gestureHooked = false;
        window.removeEventListener('pointerdown', resume, true);
        if (audioEnabled && bgmEl && !bgmMissing) {
          void bgmEl.play().catch(() => {});
        }
      };
      window.addEventListener('pointerdown', resume, true);
    }
  });
}

// If audio was previously enabled by the user, resume BGM on first interaction.
if (typeof window !== 'undefined' && audioEnabled) {
  syncBgm();
}

export function isVaultAudioEnabled(): boolean {
  return audioEnabled;
}

export function setVaultAudioEnabled(next: boolean): void {
  audioEnabled = next;
  try { localStorage.setItem(AUDIO_KEY, next ? 'on' : 'off'); } catch { /* ignore */ }
  syncBgm();
  if (next) {
    ensureSfxPools();
    playVaultUnlock();
  }
  listeners.forEach((fn) => fn());
}

function fallbackClick(): void {
  const c = getCtx();
  if (!c) return;
  try {
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(175, now + 0.045);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  } catch { /* ignore */ }
}

function fallbackFlip(): void {
  const c = getCtx();
  if (!c) return;
  try {
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(290, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.06);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  } catch { /* ignore */ }
}

function fallbackUnlock(): void {
  const c = getCtx();
  if (!c) return;
  try {
    const now = c.currentTime;
    [330, 495, 660].forEach((freq, i) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.05);
      gain.gain.setValueAtTime(0.045, now + i * 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.05 + 0.28);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.3);
    });
  } catch { /* ignore */ }
}

/** Subtle metallic click SFX (only plays when audio is unmuted). */
export function playVaultClick(): void {
  if (!audioEnabled) return;
  syncBgm();
  if (!sfxFallbackOnly && typeof Audio !== 'undefined') {
    ensureSfxPools();
    const el = flipPool[flipIdx++ % flipPool.length];
    if (el) {
      try {
        el.currentTime = 0;
        el.volume = 0.4;
        void el.play().catch(fallbackClick);
        return;
      } catch { /* fall through */ }
    }
  }
  fallbackClick();
}

/** Beat's custom card-flip.ogg SFX (only plays when audio is unmuted). */
export function playCardFlip(): void {
  if (!audioEnabled) return;
  syncBgm();
  if (!sfxFallbackOnly && typeof Audio !== 'undefined') {
    ensureSfxPools();
    const el = flipPool[flipIdx++ % flipPool.length];
    if (el) {
      try {
        el.currentTime = 0;
        el.volume = 0.58;
        void el.play().catch(fallbackFlip);
        return;
      } catch { /* fall through */ }
    }
  }
  fallbackFlip();
}

/** Beat's custom metallic vault-unlock.ogg SFX (only plays when audio is unmuted). */
export function playVaultUnlock(): void {
  if (!audioEnabled) return;
  syncBgm();
  if (!sfxFallbackOnly && typeof Audio !== 'undefined') {
    ensureSfxPools();
    const el = unlockPool[unlockIdx++ % unlockPool.length];
    if (el) {
      try {
        el.currentTime = 0;
        el.volume = 0.68;
        void el.play().catch(fallbackUnlock);
        return;
      } catch { /* fall through */ }
    }
  }
  fallbackUnlock();
}

export function useVaultAudio() {
  const [enabled, setEnabled] = useState(audioEnabled);
  useEffect(() => {
    const onChange = () => setEnabled(audioEnabled);
    listeners.add(onChange);
    return () => { listeners.delete(onChange); };
  }, []);
  const toggle = useCallback(() => {
    setVaultAudioEnabled(!audioEnabled);
  }, []);
  return {
    enabled,
    toggle,
    playClick: playVaultClick,
    playFlip: playCardFlip,
    playUnlock: playVaultUnlock,
  };
}
