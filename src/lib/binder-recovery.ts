import type { AppData, Collection, Trunk } from './types';

/**
 * Binder layout from Devin's cardvault-data sync commit efbd1f09 (Dec 18 2026, 11:35 PM CT), the last sync before
 * the 1.0.5.14 fresh install pushed an empty trunks list (first wiped sync 52efa198, Dec 19 12:54 AM CT).
 * Used only to put those binders back when the saved data has lost every binder.
 */
export const KNOWN_TRUNKS_BEFORE_WIPE: Trunk[] = [
  {
    "name": "Trunk Vol. 1",
    "sets": [
      {
        "name": "Code of the Duelist",
        "code": "COTD",
        "pages": "1-12"
      },
      {
        "name": "Beyond the Brave",
        "code": "BETB",
        "pages": "27-38"
      },
      {
        "name": "Magnificent Maestros",
        "code": "MAMS",
        "pages": "13-26"
      }
    ],
    "description": "360-slot binder · 40 pages (9 pockets per page) · pages 1–38 used, 39–40 open"
  },
  {
    "name": "Trunk Vol. 2",
    "sets": [
      {
        "name": "Duelist's Advance",
        "code": "DUAD",
        "pages": "1-12"
      },
      {
        "name": "Tactical Masters",
        "code": "TAMA",
        "pages": "13-19"
      }
    ],
    "description": "180-slot binder · 20 pages (9 pockets per page) · pages 1–19 used, 20 open · holds 2 sets"
  },
  {
    "name": "Trunk Vol. 3 – Dragon",
    "sets": [
      {
        "name": "Invasion of Chaos",
        "code": "IOC",
        "pages": "1-28"
      },
      {
        "name": "Blazing Dominion",
        "code": "BLZD",
        "pages": "29-54"
      },
      {
        "name": "The Infinite Forbidden",
        "code": "INFO",
        "pages": "55-80"
      },
      {
        "name": "Chaos Origins",
        "code": "CORI",
        "pages": "81-106"
      },
      {
        "name": "Burst Protocol",
        "code": "BPRO",
        "pages": "1-28"
      }
    ],
    "description": "440-slot binder · 110 pages (4 pockets per page) · pages 1–106 used, 107–110 open · dragon design · holds 4 sets. Invasion of Chaos added at the front Nov 22, 2026 (America/Phoenix), after Magnificent Monsters moved to Special Binder (A-Z)."
  },
  {
    "name": "Vol 4",
    "sets": [
      {
        "name": "Pharaoh's Servant",
        "code": "PSV",
        "pages": "1-12"
      },
      {
        "name": "Justice Hunters",
        "code": "JUSH",
        "pages": "13-19"
      },
      {
        "name": "Maze of Muertos",
        "code": "MZMU",
        "pages": "20-34"
      }
    ]
  }
];

const norm = (s: string | undefined | null) => (s ?? '').trim().toLowerCase();

/** The binder (and pages) a set belongs to according to the trunks list, matched by set name, then by set code. */
export function trunkMembership(trunks: Trunk[], col: Collection): { trunk: string; pages?: string } | null {
  if (col.kind !== 'set') return null;
  const name = norm(col.name);
  const code = norm(col.setCode);
  for (const t of trunks) {
    const hit = t.sets.find((s) => norm(s.name) === name);
    if (hit) return { trunk: t.name, pages: hit.pages };
  }
  if (code) {
    for (const t of trunks) {
      const hit = t.sets.find((s) => norm(s.code) === code);
      if (hit) return { trunk: t.name, pages: hit.pages };
    }
  }
  return null;
}

/**
 * Put back set-to-binder assignments that live in the trunks list but are missing on the set itself.
 * A set that already names a binder is left alone, so moving or clearing a set in the app still wins.
 */
export function restoreTrunkAssignments<T extends Pick<AppData, 'collections' | 'trunks'>>(data: T): T {
  if (!data.trunks?.length) return data;
  let changed = false;
  const collections = data.collections.map((c) => {
    if (c.kind !== 'set' || norm(c.trunk)) return c;
    const m = trunkMembership(data.trunks, c);
    if (!m) return c;
    changed = true;
    return { ...c, trunk: m.trunk, ...(c.pages || !m.pages ? {} : { pages: m.pages }) };
  });
  return changed ? { ...data, collections } : data;
}

/** True when the data has sets but no binder at all: the state the 1.0.5.14 fresh-install sync left behind. */
export function bindersWereWiped(data: Pick<AppData, 'collections' | 'trunks'>): boolean {
  if (data.trunks?.length) return false;
  if (!data.collections.some((c) => c.kind === 'set')) return false;
  return !data.collections.some((c) => c.kind === 'set' && norm(c.trunk));
}

/**
 * If every binder is gone, put back the binders from before the wipe (only those that still have at least one of
 * their sets in the data) and re-assign their sets. Returns the same object when nothing was wiped.
 */
export function recoverWipedBinders<T extends Pick<AppData, 'collections' | 'trunks'>>(data: T): T {
  if (!bindersWereWiped(data)) return data;
  const names = new Set(data.collections.filter((c) => c.kind === 'set').map((c) => norm(c.name)));
  const codes = new Set(data.collections.filter((c) => c.kind === 'set').map((c) => norm(c.setCode)).filter(Boolean));
  const trunks = KNOWN_TRUNKS_BEFORE_WIPE
    .filter((t) => t.sets.some((s) => names.has(norm(s.name)) || (s.code && codes.has(norm(s.code)))))
    .map((t) => ({ ...t, sets: t.sets.map((s) => ({ ...s })) }));
  if (!trunks.length) return data;
  return restoreTrunkAssignments({ ...data, trunks });
}

/** Load/sync repair: recover wiped binders, then fill assignments from the trunks list. */
export function repairBinders<T extends Pick<AppData, 'collections' | 'trunks'>>(data: T): T {
  return restoreTrunkAssignments(recoverWipedBinders(data));
}
