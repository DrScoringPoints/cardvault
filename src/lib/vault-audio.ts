import { useCallback, useEffect, useState } from 'react';
import { vaultAssetUrl } from './vault-icons';

const AUDIO_KEY = 'cardvault_vault_audio';

let audioEnabled = false;
try {
  audioEnabled = localStorage.getItem(AUDIO_KEY) === 'on';
} catch { /* ignore */ }

const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;
let bgmEl: HTMLAudioElement | null = null;
let bgmMissing = false;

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
    const el = new Audio(vaultAssetUrl('vault-audio/vault-bgm.mp3'));
    el.loop = true;
    el.volume = 0.28;
    el.addEventListener('error', () => { bgmMissing = true; });
    bgmEl = el;
  }
  void bgmEl.play().catch(() => { /* autoplay blocked or file not yet dropped in */ });
}

export function isVaultAudioEnabled(): boolean {
  return audioEnabled;
}

export function setVaultAudioEnabled(next: boolean): void {
  audioEnabled = next;
  try { localStorage.setItem(AUDIO_KEY, next ? 'on' : 'off'); } catch { /* ignore */ }
  syncBgm();
  if (next) playVaultClick();
  listeners.forEach((fn) => fn());
}

/** Subtle metallic bank-safe click SFX (only plays when audio is unmuted). */
export function playVaultClick(): void {
  if (!audioEnabled) return;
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

/** Crisp Tag Force–style card-flip SFX (only plays when audio is unmuted). */
export function playCardFlip(): void {
  if (!audioEnabled) return;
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

/** Deep gold vault chime when entering the vault (only plays when audio is unmuted). */
export function playVaultUnlock(): void {
  if (!audioEnabled) return;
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
