import { useSyncExternalStore } from 'react';

/**
 * The scan session (1.0.5.9 fix pass). A scan that opens a card page (more than one rarity, a corrected read, or an
 * already-owned printing) starts a session: the scan bar stays up with "Back to scanner", and picking a rarity with
 * "I have this" (or ticking the card owned) goes back to the camera, unless "Stay on this card" is checked.
 */
export interface ScanSession {
  active: boolean;
  code: string;
  name: string | null;
  /** Owned ticks seen when the session started, per collection id + row key. */
  before: Record<string, string>;
}

let session: ScanSession = { active: false, code: '', name: null, before: {} };
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function startScanSession(code: string, name: string | null, before: Record<string, string> = {}): void {
  session = { active: true, code, name, before };
  emit();
}

export function endScanSession(): void {
  if (!session.active) return;
  session = { active: false, code: '', name: null, before: {} };
  emit();
}

export const getScanSession = () => session;

export function useScanSession(): ScanSession {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getScanSession, getScanSession);
}

export const STAY_KEY = 'cardvault-scan-stay';
export function stayOnCard(): boolean {
  try { return localStorage.getItem(STAY_KEY) === '1'; } catch { return false; }
}

/** Owned-tick signature of every row of this card, to tell a pick apart from other changes. */
export function ownedSignature(collections: { id: string; cards: { name: string; number: string; owned: boolean; ownedUpdatedAt?: string; ownedPrinting?: string }[] }[], name: string): Record<string, string> {
  const out: Record<string, string> = {};
  const n = name.toLowerCase();
  for (const col of collections) {
    for (const c of col.cards) {
      if (c.name.toLowerCase() !== n) continue;
      out[`${col.id}|${c.number}|${c.name}`.toLowerCase()] = `${c.owned ? 1 : 0}|${c.ownedUpdatedAt ?? ''}|${c.ownedPrinting ?? ''}`;
    }
  }
  return out;
}

/** True when a row of this card became owned, or its owned tick changed, since the session started. */
export function pickedSince(before: Record<string, string>, now: Record<string, string>): boolean {
  for (const [k, v] of Object.entries(now)) {
    if (!v.startsWith('1|')) continue;
    if (before[k] !== v) return true;
  }
  return false;
}
