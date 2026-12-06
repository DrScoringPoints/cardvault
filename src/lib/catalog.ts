import curated from '../data/booster-sets.json';
import { slug } from './importer';
import type { AppData, Card, Collection } from './types';
import { dbGet, dbSet } from './db';
import { getCardsets, type CardInfo, type TcgSet } from './ygo';

export type Series = 'main' | 'side';

type CuratedRow = { code: string; name: string; aka?: string };
const lists = curated as { main: CuratedRow[]; side: CuratedRow[]; exclude?: CuratedRow[] };

export const normSetName = (s: string) =>
  s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();

const byName = new Map<string, Series>();
for (const [series, rows] of [['main', lists.main], ['side', lists.side]] as const) {
  for (const row of rows) {
    byName.set(normSetName(row.name), series);
    if (row.aka) byName.set(normSetName(row.aka), series);
  }
}

const excludeNames = new Set((lists.exclude ?? []).map((r) => normSetName(r.name)));

/** Product names that are never a main or side booster (tins, promos, structure decks, etc.). */
export const EXCLUDE_RE = /structure deck|starter deck|starter set|\bdecks\b|\btins?\b|mega[ -]?pack|mega tin|ots tournament|tournament pack|championship|prize card|promotional|\bpromos?\b|speed duel|duelist pack|legendary decks?|lost art|advent calendar|demo deck|movie pack|premium pack|gold series|astral pack|champion pack|battle pack|thank you pack|winner'?s pack|limited pack|chronicles deck|rarity collection|quarter century|collector'?s tin|world championship|kc grand|dark beginning|dark revelation|retro pack|hobby league|exclusive pack|secret utility|sabrina/i;

const SIDE_PREFIX = /^(battles of legend|dragons of legend|ghosts from the past|maze of |magnificent |brothers of legend|duel overload|duel power|justice hunters|phantom revenge|glorious victors|tactical masters|amazing defenders|ancient guardians|crossover breakers|dark saviors|destiny soldiers|fists of the gadgets|fusion enforcers|genesis impact|hidden summoners|high-speed riders|king'?s court|mystic fighters|number hunters|pendulum evolution|secret slayers|shadows in valhalla|spirit warriors|the grand creators|the infinity chasers|the secret forces|toon chaos|valiant smashers|wing raiders|wild survivors)\b/i;

/** Classify a TCG set as a main (core) booster, a side booster, or neither. Curated list first (name, not code alone), then a conservative heuristic for unknown future sets. */
export function classifySet(set: { name: string; code: string; count: number; tcgDate?: string }): Series | null {
  const n = normSetName(set.name);
  if (byName.has(n)) return byName.get(n)!;
  if (excludeNames.has(n)) return null;
  if (!set.tcgDate) return null;
  if (EXCLUDE_RE.test(set.name)) return null;
  if (SIDE_PREFIX.test(set.name)) return 'side';
  const letters = /^[A-Z]{4}$/.test(set.code.toUpperCase());
  // Prefer excluding unknowns unless they look like a core booster pack.
  if (letters && set.count >= 90 && set.count <= 130) return 'main';
  return null;
}

/** Match an existing collection to a catalog set by name (never by set code alone — codes can be shared). */
export function findExisting(collections: Collection[], set: { name: string; code: string }): Collection | undefined {
  const n = normSetName(set.name);
  return collections.find((c) => {
    if (c.kind === 'custom' || c.kind === 'binder') return false;
    return normSetName(c.name) === n;
  });
}

const uniqueId = (id: string, used: Set<string>) => {
  if (!used.has(id)) return id;
  let i = 2;
  while (used.has(`${id}-${i}`)) i++;
  return `${id}-${i}`;
};

export interface CatalogSyncResult {
  data: AppData;
  changed: boolean;
  added: number;
  newlyFlagged: number;
  notice?: string;
}

function isRebuildableCatalog(c: Collection): boolean {
  return c.origin === 'catalog' || (c.source === 'YGOPRODeck' && c.kind === 'set');
}

function hasUserTicks(c: Collection): boolean {
  return c.cards.some((x) => x.owned || x.ownedUpdatedAt);
}

/** Merge classified booster sets into the user's collections without duplicating or dropping ticks. */
export function applyCatalog(data: AppData, sets: TcgSet[], opts: { badgeNew: boolean; previousCodes: string[] }): CatalogSyncResult {
  const prev = new Set(previousCodes(opts.previousCodes));
  const next = data.collections.map((c) => ({ ...c }));
  const used = new Set(next.map((c) => c.id));
  let added = 0, newlyFlagged = 0;

  for (const s of sets) {
    const series = classifySet(s);
    if (!series) continue;
    const codeKey = s.code.toUpperCase();
    const isUnseen = !prev.has(codeKey) && !prev.has(`NAME:${normSetName(s.name)}`);
    const isNew = opts.badgeNew && isUnseen;
    const existing = findExisting(next, s);
    if (existing) {
      existing.series = series;
      existing.tcgDate = existing.tcgDate || s.tcgDate;
      existing.officialCount = s.count;
      existing.setCode = existing.setCode || s.code;
      if (isNew) { existing.isNew = true; newlyFlagged++; }
    } else {
      const id = uniqueId(slug(s.name) || s.code.toLowerCase(), used);
      used.add(id);
      next.push({
        id,
        name: s.name,
        kind: 'set',
        source: 'YGOPRODeck',
        origin: 'catalog',
        series,
        setCode: s.code,
        tcgDate: s.tcgDate || undefined,
        officialCount: s.count,
        isNew: isNew || undefined,
        cardsLoaded: false,
        cards: [],
      });
      added++;
      if (isNew) newlyFlagged++;
    }
  }

  const kept = next.filter((c) => {
    if (!isRebuildableCatalog(c) || hasUserTicks(c) || c.kind !== 'set') return true;
    const series = classifySet({ name: c.name, code: c.setCode ?? '', count: c.officialCount ?? 0, tcgDate: c.tcgDate });
    return series != null;
  });
  const removed = kept.length !== next.length;

  const reallyChanged = added > 0 || removed || kept.some((c) => {
    const old = data.collections.find((x) => x.id === c.id);
    if (!old) return true;
    return old.series !== c.series || old.officialCount !== c.officialCount || old.tcgDate !== c.tcgDate || old.setCode !== c.setCode || old.isNew !== c.isNew;
  });

  let notice: string | undefined;
  if (opts.badgeNew && newlyFlagged) notice = newlyFlagged === 1 ? '1 new booster set was added.' : `${newlyFlagged} new booster sets were added.`;
  else if (!opts.badgeNew && added) notice = `Added ${added} main and side booster sets from the catalog. Open a set to load its card list.`;

  return {
    data: reallyChanged ? { ...data, collections: kept, updatedAt: new Date().toISOString() } : data,
    changed: reallyChanged,
    added,
    newlyFlagged,
    notice,
  };
}

function previousCodes(codes: string[]): string[] { return codes; }

export function catalogCodesFrom(sets: TcgSet[]): string[] {
  const out: string[] = [];
  for (const s of sets) {
    if (!classifySet(s)) continue;
    if (s.code) out.push(s.code.toUpperCase());
    out.push(`NAME:${normSetName(s.name)}`);
  }
  return out;
}

/** Attach fetched cards onto a catalog collection, keeping any owned ticks already recorded. */
export function attachSetCards(col: Collection, incoming: Card[]): Collection {
  const byKey = new Map(col.cards.map((c) => [`${c.number}|${c.name}`.toLowerCase(), c]));
  const byName = new Map(col.cards.map((c) => [c.name.toLowerCase(), c]));
  const cards = incoming.map((c, i) => {
    const prev = byKey.get(`${c.number}|${c.name}`.toLowerCase()) ?? byName.get(c.name.toLowerCase());
    return { ...c, id: `${col.id}:${i}`, owned: prev?.owned ?? c.owned, ownedUpdatedAt: prev?.ownedUpdatedAt };
  });
  return { ...col, cards, cardsLoaded: true, isNew: undefined };
}

const META_KEY = 'catalog-meta';
const DAY = 24 * 3600 * 1000;

export function cardsFromSetInfo(infos: CardInfo[], setName: string, setCode: string, colId: string): Card[] {
  return infos.map((info, i) => {
    const p = info.printings.find((x) => x.setName.toLowerCase() === setName.toLowerCase())
      ?? info.printings.find((x) => x.setCode.toUpperCase().startsWith(setCode.toUpperCase() + '-') || x.setCode.toUpperCase().startsWith(setCode.toUpperCase()));
    return {
      id: `${colId}:${i}`,
      number: p?.setCode ?? '',
      name: info.name,
      rarity: p?.rarity ?? '',
      price: p?.price ?? info.tcgplayerPrice ?? null,
      owned: false,
    };
  });
}

/** Fetch the public set list (cached a day) and merge classified boosters into the collection. */
export async function runCatalogSync(data: AppData, force = false) {
  const meta = await dbGet<{ at: number; codes: string[] }>('kv', META_KEY);
  const stale = !meta || Date.now() - meta.at > DAY;
  const needNet = force || stale;
  const sets = await getCardsets(needNet);
  const result = applyCatalog(data, sets, { badgeNew: Boolean(meta) && needNet, previousCodes: meta?.codes ?? [] });
  if (needNet || result.changed) await dbSet('kv', META_KEY, { at: Date.now(), codes: catalogCodesFrom(sets) });
  return result;
}
