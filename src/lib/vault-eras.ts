import type { Collection } from './types';
import { computeStats } from './stats';

export type VaultEraId =
  | 'started'
  | 'dm'
  | 'gx'
  | '5ds'
  | 'zexal'
  | 'arcv'
  | 'vrains'
  | 'modern'
  | 'other';

export interface VaultEraDef {
  id: VaultEraId;
  label: string;
  shortLabel: string;
  years: string;
  accent: string;
}

export const VAULT_ERAS: VaultEraDef[] = [
  { id: 'started', label: 'My Started Sets', shortLabel: 'Started', years: 'Active', accent: '#f5d06c' },
  { id: 'dm', label: 'Duel Monsters', shortLabel: 'DM', years: '2002–2005', accent: '#f59e0b' },
  { id: 'gx', label: 'GX', shortLabel: 'GX', years: '2005–2008', accent: '#ef4444' },
  { id: '5ds', label: "5D's", shortLabel: "5D's", years: '2008–2011', accent: '#38bdf8' },
  { id: 'zexal', label: 'ZEXAL', shortLabel: 'ZEXAL', years: '2011–2014', accent: '#a855f7' },
  { id: 'arcv', label: 'ARC-V', shortLabel: 'ARC-V', years: '2014–2017', accent: '#22c55e' },
  { id: 'vrains', label: 'VRAINS', shortLabel: 'VRAINS', years: '2017–2020', accent: '#06b6d4' },
  { id: 'modern', label: 'Modern', shortLabel: 'Modern', years: '2020+', accent: '#eab308' },
  { id: 'other', label: 'Other & Custom', shortLabel: 'Other', years: 'Misc', accent: '#94a3b8' },
];

const DM_CODES = new Set([
  'LOB', 'MRD', 'MRL', 'SRL', 'PSV', 'LON', 'LOD', 'PGD', 'MFC', 'DCR', 'IOC', 'AST', 'SOD', 'RDS', 'FET', 'TLM',
  'DB1', 'DB2', 'DR1', 'DR2', 'TP1', 'TP2', 'TP3', 'TP4', 'TP5',
]);

export function classifySetEra(col: Collection): Exclude<VaultEraId, 'started'> {
  if (col.kind !== 'set') return 'other';
  const code = (col.setCode ?? '').toUpperCase().split('-')[0].trim();
  if (code && DM_CODES.has(code)) return 'dm';
  const d = (col.tcgDate ?? '').trim();
  if (!d || !/^\d{4}/.test(d)) return 'other';
  if (d < '2005-06-01') return 'dm';
  if (d < '2008-08-01') return 'gx';
  if (d < '2011-08-01') return '5ds';
  if (d < '2014-08-01') return 'zexal';
  if (d < '2017-08-01') return 'arcv';
  if (d < '2020-05-01') return 'vrains';
  return 'modern';
}

export function isStartedSet(col: Collection): boolean {
  if (col.kind === 'binder') return false;
  if (col.isNew) return true;
  for (let i = 0; i < col.cards.length; i++) {
    if (col.cards[i].owned) return true;
  }
  return false;
}

export interface EraDrawerGroup {
  era: VaultEraDef;
  collections: Collection[];
  ownedCards: number;
  totalCards: number;
}

export function buildEraDrawers(collections: Collection[]): EraDrawerGroup[] {
  const nonBinders = collections.filter((c) => c.kind !== 'binder');
  const buckets = new Map<VaultEraId, Collection[]>();
  for (const e of VAULT_ERAS) buckets.set(e.id, []);

  for (const col of nonBinders) {
    if (isStartedSet(col)) buckets.get('started')!.push(col);
    const eraId = classifySetEra(col);
    buckets.get(eraId)!.push(col);
  }

  // Sort each bucket: started sets first, then newest release date or alphabetical.
  const sortCols = (list: Collection[], eraId: VaultEraId) =>
    [...list].sort((a, b) => {
      if (eraId !== 'started') {
        const as = isStartedSet(a) ? 0 : 1;
        const bs = isStartedSet(b) ? 0 : 1;
        if (as !== bs) return as - bs;
      }
      const ad = a.tcgDate ?? '';
      const bd = b.tcgDate ?? '';
      if (eraId === 'modern' || eraId === 'started') {
        if (ad !== bd) return bd.localeCompare(ad);
      } else if (ad !== bd) {
        return ad.localeCompare(bd);
      }
      return a.name.localeCompare(b.name);
    });

  return VAULT_ERAS.map((era) => {
    const cols = sortCols(buckets.get(era.id) ?? [], era.id);
    let ownedCards = 0;
    let totalCards = 0;
    for (const c of cols) {
      const s = computeStats(c.cards);
      ownedCards += s.owned;
      totalCards += s.total;
    }
    return { era, collections: cols, ownedCards, totalCards };
  });
}
