import type { AppData, Card, Collection, SheetReported, Trunk } from './types';

export type Cell = string | number | boolean | Date | null | undefined;
export interface RawSheet { name: string; rows: Cell[][] }

export interface ImportSummary {
  collections: { id: string; name: string; kind: string; cards: number; owned: number; groups: number }[];
  trunks: number;
  skippedTabs: string[];
  skippedRows: number;
}
export interface ImportResult { collections: Collection[]; trunks: Trunk[]; summary: ImportSummary }

const str = (c: Cell): string => (c == null ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c).trim());
const isBlank = (c: Cell) => str(c) === '';
const norm = (c: Cell) => str(c).toLowerCase().replace(/\s+/g, ' ');
export const slug = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function parseMoney(c: Cell): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null;
  const s = str(c).replace(/[$,\s]/g, '');
  if (!s || /^(n\/a|-|—|unpriced)$/i.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseOwned(c: Cell): boolean | null {
  if (typeof c === 'boolean') return c;
  if (typeof c === 'number') return null; // plain numbers are counts, not checkmarks
  const s = norm(c);
  if (['true', 'yes', 'y', 'x', '✓', '✔', '1'].includes(s)) return true;
  if (['false', 'no', 'n', '0'].includes(s)) return false;
  return null;
}

const HEADER_ALIASES: Record<string, string[]> = {
  number: ['card #', 'set code #', 'set code', 'card number', 'number'],
  name: ['card name', 'name'],
  rarity: ['rarity'],
  price: ['price usd', 'tcgplayer price', 'price', 'value'],
  owned: ['owned'],
  page: ['binder page', 'page'],
  slot: ['slot'],
  set: ['set', 'set name'],
  note: ['other printings', 'debut printing', 'notes', 'note'],
};

function mapHeader(row: Cell[]): { cols: Record<string, number>; noteLabel?: string } | null {
  const cols: Record<string, number> = {};
  let noteLabel: string | undefined;
  row.forEach((cell, i) => {
    const h = norm(cell);
    if (!h) return;
    for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(h) && !(key in cols)) {
        cols[key] = i;
        if (key === 'note') noteLabel = str(cell);
      }
    }
  });
  return 'name' in cols && 'owned' in cols ? { cols, noteLabel } : null;
}

function parseReported(rows: Cell[][], end: number): SheetReported {
  const rep: SheetReported = {};
  for (let r = 0; r < end; r++) {
    const label = norm(rows[r]?.[0]);
    const val = rows[r]?.[1];
    if (label === 'total cards') rep.total = parseMoney(val) ?? undefined;
    else if (label === 'owned') rep.owned = parseMoney(val) ?? undefined;
    else if (label === 'cost to complete') rep.cost = parseMoney(val) ?? undefined;
    else if (label === 'set value (all)') rep.value = parseMoney(val) ?? undefined;
  }
  return rep;
}

const normSet = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function parseCardTab(sheet: RawSheet, headerRow: number, m: NonNullable<ReturnType<typeof mapHeader>>, counters: { skipped: number }): Collection {
  const { rows } = sheet;
  const { cols } = m;
  const title = str(rows[0]?.[0]);
  const name = (title.split(/\s+[—–]\s+/)[0] || sheet.name).trim();
  const desc = str(rows[1]?.[0]);
  const hasNumberCol = 'number' in cols;
  const kind: Collection['kind'] = 'set' in cols ? 'binder' : 'set';
  const id = slug(name || sheet.name);
  const cards: Card[] = [];
  let group: string | undefined;
  const get = (row: Cell[], key: string) => (key in cols ? row[cols[key]] : undefined);

  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (row.every(isBlank)) continue;
    const cardName = str(get(row, 'name'));
    const number = str(get(row, 'number'));
    const ownedCell = get(row, 'owned');
    const ownedParsed = parseOwned(ownedCell);
    const othersBlank = row.every((c, i) => i === (cols.name ?? 0) || isBlank(c));
    if (cardName && othersBlank && !number) {
      // section header row (gray/bold pack name in the sheet): only the first cell is filled
      if (/^owned\b/i.test(cardName)) group = 'Owned';
      else if (/^unowned\b/i.test(cardName)) group = undefined;
      else group = cardName.split(/\s+·\s+/)[0].trim();
      continue;
    }
    if (cards.length && row.some((c) => norm(c) === 'owned')) break; // a second table (e.g. a per-set summary) starts below the cards
    if (!cardName || (hasNumberCol && !number) || (ownedParsed == null && !isBlank(ownedCell))) { counters.skipped++; continue; }
    const page = parseMoney(get(row, 'page'));
    const slot = parseMoney(get(row, 'slot'));
    const card: Card = {
      id: `${id}:${cards.length}`,
      number,
      name: cardName,
      rarity: str(get(row, 'rarity')),
      price: parseMoney(get(row, 'price')),
      owned: ownedParsed === true,
      ownedUpdatedAt: new Date().toISOString(),
    };
    if (page != null) card.page = page;
    if (slot != null) card.slot = slot;
    const set = str(get(row, 'set'));
    if (set) card.set = set;
    if (group && group !== 'Owned') card.group = group;
    const note = str(get(row, 'note'));
    if (note) card.note = note;
    cards.push(card);
  }
  const setCode = /set code\s+([A-Z0-9]+(?:-[A-Z]+)?)/i.exec(desc)?.[1];
  return {
    id, name, kind, source: sheet.name,
    origin: 'import',
    description: desc || undefined,
    setCode,
    noteLabel: m.noteLabel,
    reported: parseReported(rows, headerRow),
    cards,
  };
}

function parseTrunks(sheet: RawSheet): Trunk[] {
  const trunks: Trunk[] = [];
  let cur: Trunk | undefined;
  let cols: { set: number; code: number; pages: number } | undefined;
  const rows = sheet.rows;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const first = str(row[0]);
    const othersBlank = row.slice(1).every(isBlank);
    const orderAt = (i: number) => norm(rows[i]?.[0]) === 'order' && norm(rows[i]?.[1]) === 'set';
    if (first && othersBlank && orderAt(r + 2)) {
      // block title: trunk volumes are kept, other blocks (e.g. the personal binder) just end the current trunk
      cols = undefined;
      if (!/\btrunk\b/i.test(first)) { cur = undefined; continue; }
      cur = { name: first, sets: [] };
      trunks.push(cur);
      const next = str(rows[r + 1]?.[0]);
      if (next && !/^order$/i.test(next)) cur.description = next;
      continue;
    }
    if (norm(row[0]) === 'order' && norm(row[1]) === 'set') {
      cols = { set: 1, code: row.findIndex((c) => norm(c) === 'set code'), pages: row.findIndex((c) => norm(c) === 'binder pages') };
      continue;
    }
    if (/^(grand total|special pulls)/i.test(first)) { cur = undefined; cols = undefined; continue; }
    if (cur && cols && str(row[cols.set]) && !isBlank(row[0]) && typeof row[0] !== 'undefined' && !isNaN(Number(row[0]))) {
      cur.sets.push({ name: str(row[cols.set]), code: cols.code >= 0 ? str(row[cols.code]) : undefined, pages: cols.pages >= 0 ? str(row[cols.pages]) : undefined });
    }
  }
  return trunks.filter((t) => t.sets.length);
}

/** Turn raw sheet matrices (from CSV or XLSX) into collections + trunk grouping. */
export function importSheets(sheets: RawSheet[]): ImportResult {
  const collections: Collection[] = [];
  let trunks: Trunk[] = [];
  const skippedTabs: string[] = [];
  const counters = { skipped: 0 };

  for (const sheet of sheets) {
    const rows = sheet.rows.filter((r): r is Cell[] => Array.isArray(r));
    sheet.rows = rows;
    let headerAt = -1;
    let mapped: ReturnType<typeof mapHeader> = null;
    for (let r = 0; r < Math.min(rows.length, 60); r++) {
      mapped = mapHeader(rows[r]);
      if (mapped) { headerAt = r; break; }
    }
    if (mapped && headerAt >= 0) {
      const col = parseCardTab(sheet, headerAt, mapped, counters);
      if (col.cards.length) {
        const dup = collections.findIndex((c) => c.id === col.id);
        if (dup >= 0) collections[dup] = col; else collections.push(col);
      } else skippedTabs.push(sheet.name);
    } else if (/trunk/i.test(sheet.name) || str(rows[0]?.[0]).toLowerCase() === 'trunks' || rows.some((r) => /^trunk vol/i.test(str(r?.[0])))) {
      trunks = parseTrunks(sheet);
    } else skippedTabs.push(sheet.name);
  }

  // Link set collections to their trunk volume by (normalized) set name.
  for (const t of trunks) {
    for (const s of t.sets) {
      const key = normSet(s.name);
      const col = collections.find((c) => c.kind === 'set' && (normSet(c.name) === key || (s.code && c.setCode?.startsWith(s.code))));
      if (col) { col.trunk = t.name; col.pages = s.pages; }
    }
  }

  return {
    collections, trunks,
    summary: {
      collections: collections.map((c) => ({ id: c.id, name: c.name, kind: c.kind, cards: c.cards.length, owned: c.cards.filter((x) => x.owned).length, groups: new Set(c.cards.map((x) => x.group).filter(Boolean)).size })),
      trunks: trunks.length,
      skippedTabs,
      skippedRows: counters.skipped,
    },
  };
}

const keyOf = (c: Card) => `${c.number}|${c.name}|${c.rarity}`.toLowerCase();

/** Merge an import into existing data. Same-id collections are replaced; optionally keep in-app owned ticks. */
export function mergeImport(existing: AppData, incoming: ImportResult, keepLocalOwned: boolean): AppData {
  const ts = new Date().toISOString();
  const byId = new Map(existing.collections.map((c) => [c.id, c]));
  for (const col of incoming.collections) {
    const old = byId.get(col.id);
    type Kept = { owned: boolean; ownedUpdatedAt?: string; page?: number; slot?: number; slotUpdatedAt?: string; extraOwned?: Card['extraOwned'] };
    const pool = new Map<string, Kept[]>();
    const slots = new Map<string, Kept[]>();
    if (old) {
      for (const c of old.cards) {
        const k = keyOf(c);
        if (keepLocalOwned) (pool.get(k) ?? pool.set(k, []).get(k)!).push({ owned: c.owned, ownedUpdatedAt: c.ownedUpdatedAt, extraOwned: c.extraOwned });
        if (c.slotUpdatedAt) (slots.get(k) ?? slots.set(k, []).get(k)!).push({ owned: c.owned, page: c.page, slot: c.slot, slotUpdatedAt: c.slotUpdatedAt });
      }
    }
    for (const c of col.cards) {
      const k = keyOf(c);
      const q = pool.get(k);
      if (q?.length) {
        const prev = q.shift()!;
        c.owned = prev.owned;
        c.ownedUpdatedAt = prev.ownedUpdatedAt ?? ts;
        if (prev.extraOwned?.length) c.extraOwned = prev.extraOwned;
      } else {
        c.ownedUpdatedAt = c.ownedUpdatedAt ?? ts;
      }
      const moved = slots.get(k);
      if (moved?.length) {
        const prev = moved.shift()!;
        if (prev.page != null) c.page = prev.page;
        if (prev.slot != null) c.slot = prev.slot;
        c.slotUpdatedAt = prev.slotUpdatedAt;
      }
    }
    byId.set(col.id, col);
  }
  const trunks = incoming.trunks.length ? incoming.trunks : existing.trunks;
  const collections = [...byId.values()];
  if (!incoming.trunks.length) { /* keep existing trunk links */ }
  else for (const col of collections) {
    if (col.kind !== 'set') continue;
    const t = trunks.find((tr) => tr.sets.some((s) => normSet(s.name) === normSet(col.name)));
    if (t) { col.trunk = t.name; col.pages = t.sets.find((s) => normSet(s.name) === normSet(col.name))?.pages; }
  }
  return { version: 1, collections, trunks, updatedAt: new Date().toISOString() };
}
