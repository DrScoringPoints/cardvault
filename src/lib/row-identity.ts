import type { Card } from './types';

/**
 * Stable identity of a set row: its set code + card name (case-insensitive). Unlike the array id
 * (`${collectionId}:${index}`), it does not change when rows are renumbered, and two rows never share it unless they
 * are the same code and card.
 */
export const rowKey = (c: Pick<Card, 'number' | 'name'>): string => `${c.number ?? ''}|${c.name ?? ''}`.trim().toLowerCase();

/**
 * Pick the row a UI action targets. The id is used when it names exactly one row. If ids are duplicated (a sync merge
 * with an older copy), the row is chosen by its stable key when the caller passed one, and nothing is chosen when the
 * target is still ambiguous, so a mark can never land on a different row.
 */
export function targetRowIndex(cards: Card[], cardId: string, key?: string): number {
  const byId = cards.map((c, i) => (c.id === cardId ? i : -1)).filter((i) => i >= 0);
  if (byId.length === 1) return byId[0];
  if (key) {
    const pool = byId.length ? byId : cards.map((_, i) => i);
    const byKey = pool.filter((i) => rowKey(cards[i]) === key.toLowerCase());
    if (byKey.length === 1) return byKey[0];
  }
  return -1;
}

/**
 * Carry the latest owned fields onto a freshly hydrated card list. Rows are paired by stable key (set code + name);
 * a row whose key is not unique on either side falls back to a unique id, and is otherwise left as hydrated.
 */
export function carryOwnedByRow<T extends Card>(hydrated: T[], latest: Card[], pick: (c: Card) => Partial<Card>): T[] {
  const count = (list: Card[]) => {
    const m = new Map<string, number>();
    for (const c of list) m.set(rowKey(c), (m.get(rowKey(c)) ?? 0) + 1);
    return m;
  };
  const hCount = count(hydrated);
  const lCount = count(latest);
  const byKey = new Map(latest.map((c) => [rowKey(c), c]));
  const idCount = new Map<string, number>();
  for (const c of latest) idCount.set(c.id, (idCount.get(c.id) ?? 0) + 1);
  const byId = new Map(latest.filter((c) => idCount.get(c.id) === 1).map((c) => [c.id, c]));
  return hydrated.map((c) => {
    const k = rowKey(c);
    let cur: Card | undefined;
    if (hCount.get(k) === 1 && lCount.get(k) === 1) cur = byKey.get(k);
    else cur = byId.get(c.id);
    // Same id but a different row (duplicate ids from an older copy): never copy.
    if (cur && rowKey(cur) !== k) cur = undefined;
    return cur ? { ...c, ...pick(cur) } : c;
  });
}
