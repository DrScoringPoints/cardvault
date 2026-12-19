import type { Collection } from './types';
import { ownedEntries, type OwnedEntry } from './stats';

export const TOP25_STORAGE_KEY = 'cardvault_top25_prev';

export type PollMoveKind = 'up' | 'down' | 'steady' | 'new';

export interface RankedPollCard {
  rank: number;
  entry: OwnedEntry;
  move: PollMoveKind;
  delta: number | null;
  prevRank: number | null;
}

export interface Top25PollResult {
  top25: RankedPollCard[];
  alsoReceivingVotes: RankedPollCard[];
  totalTop25Value: number;
  allRankedKeys: string[];
}

/**
 * Ranks the user's most valuable owned cards by total value (unitPrice * qty, matching Portfolio),
 * deduplicated per unique owned printing key from ownedEntries().
 */
export function rankTopCards(collections: Collection[], limit = 30): OwnedEntry[] {
  const entries = ownedEntries(collections).filter((e) => e.value != null && e.value > 0);
  entries.sort((a, b) => {
    const va = a.value ?? 0;
    const vb = b.value ?? 0;
    if (vb !== va) return vb - va;
    const ua = a.unit ?? 0;
    const ub = b.unit ?? 0;
    if (ub !== ua) return ub - ua;
    return a.name.localeCompare(b.name);
  });
  return entries.slice(0, limit);
}

/**
 * Computes CFB AP Poll–style rank movement compared to a previous ordered list of entry keys.
 */
export function computePollMovement(entries: OwnedEntry[], prevKeys: string[]): Top25PollResult {
  const hasPrev = prevKeys.length > 0;
  const prevMap = new Map<string, number>();
  for (let i = 0; i < prevKeys.length; i++) {
    prevMap.set(prevKeys[i], i + 1);
  }

  const ranked: RankedPollCard[] = entries.map((entry, idx) => {
    const rank = idx + 1;
    if (!hasPrev) {
      return { rank, entry, move: 'steady', delta: 0, prevRank: null };
    }
    const prevRank = prevMap.get(entry.key) ?? null;
    if (prevRank == null) {
      return { rank, entry, move: 'new', delta: null, prevRank: null };
    }
    if (prevRank > rank) {
      return { rank, entry, move: 'up', delta: prevRank - rank, prevRank };
    }
    if (prevRank < rank) {
      return { rank, entry, move: 'down', delta: rank - prevRank, prevRank };
    }
    return { rank, entry, move: 'steady', delta: 0, prevRank };
  });

  const top25 = ranked.slice(0, 25);
  const alsoReceivingVotes = ranked.slice(25, 30);
  const totalTop25Value = top25.reduce((sum, r) => sum + (r.entry.value ?? 0), 0);
  return {
    top25,
    alsoReceivingVotes,
    totalTop25Value,
    allRankedKeys: ranked.map((r) => r.entry.key),
  };
}

interface StoredPoll {
  current: string[];
  previous: string[];
}

export function loadPollSnapshot(): StoredPoll {
  try {
    const raw = localStorage.getItem(TOP25_STORAGE_KEY);
    if (!raw) return { current: [], previous: [] };
    const parsed = JSON.parse(raw) as Partial<StoredPoll>;
    if (Array.isArray(parsed)) {
      return { current: parsed.filter((x): x is string => typeof x === 'string'), previous: [] };
    }
    return {
      current: Array.isArray(parsed.current) ? parsed.current.filter((x): x is string => typeof x === 'string') : [],
      previous: Array.isArray(parsed.previous) ? parsed.previous.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { current: [], previous: [] };
  }
}

/**
 * Compares the live ranking against the persisted poll snapshot.
 * If the top 30 order changed since the last visit, shifts old current -> previous so movement badges persist.
 */
export function resolveAndPersistPoll(collections: Collection[]): Top25PollResult {
  const entries = rankTopCards(collections, 30);
  const liveKeys = entries.map((e) => e.key);
  const stored = loadPollSnapshot();

  const sameOrder =
    stored.current.length === liveKeys.length &&
    stored.current.every((k, i) => k === liveKeys[i]);

  let compareAgainst = stored.previous;
  if (!sameOrder && liveKeys.length > 0) {
    compareAgainst = stored.current.length > 0 ? stored.current : [];
    try {
      localStorage.setItem(
        TOP25_STORAGE_KEY,
        JSON.stringify({ current: liveKeys, previous: compareAgainst }),
      );
    } catch { /* ignore */ }
  }

  return computePollMovement(entries, compareAgainst);
}
