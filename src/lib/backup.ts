import { pruneEmptyTrunks } from './binders';
import { stripPrintings } from './printings';
import { CONDITIONS, type AppData, type BoxCheck, type Card, type CardCondition, type Collection, type ExtraOwned, type PriceMark, type SheetReported, type Trunk, type WishItem, type WorthSnapshot, type BrowsePrefs, type BrowseSort, type BrowseView } from './types';

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const asStr = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : v == null ? fallback : String(v));
const asNum = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Extra owned rarities of a row (1.0.5.8). Bad entries are skipped, not fatal. */
function parseExtraOwned(raw: unknown): ExtraOwned[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtraOwned[] = [];
  for (const r of raw) {
    if (!isRec(r)) continue;
    const ownedPrinting = asStr(r.ownedPrinting).trim();
    if (!ownedPrinting) continue;
    const e: ExtraOwned = { ownedPrinting };
    if (r.ownedEdition === '1st' || r.ownedEdition === 'unl' || r.ownedEdition === 'le') e.ownedEdition = r.ownedEdition;
    if (CONDITIONS.includes(r.condition as CardCondition) && r.condition !== 'NM') e.condition = r.condition as CardCondition;
    const qty = asNum(r.qty); if (qty != null && qty >= 1 && qty !== 1) e.qty = Math.floor(qty);
    const basis = asNum(r.basis); if (basis != null && basis >= 0) e.basis = basis;
    const paid = asNum(r.paid); if (paid != null && paid >= 0) e.paid = paid;
    const addedAt = asStr(r.addedAt); if (addedAt) e.addedAt = addedAt;
    const updatedAt = asStr(r.updatedAt); if (updatedAt) e.updatedAt = updatedAt;
    if (r.deleted === true) e.deleted = true;
    if (r.keepBoth === true) e.keepBoth = true;
    out.push(e);
  }
  return out;
}

function parseCard(raw: unknown, where: string): Card {
  if (!isRec(raw)) throw new Error(`${where} is not a card.`);
  const id = asStr(raw.id).trim();
  const name = asStr(raw.name).trim();
  if (!id) throw new Error(`${where} is missing an id.`);
  if (!name) throw new Error(`${where} is missing a name.`);
  if (typeof raw.owned !== 'boolean') throw new Error(`${where} ("${name}") is missing an owned flag.`);
  const price = raw.price == null ? null : asNum(raw.price);
  if (raw.price != null && price == null) throw new Error(`${where} ("${name}") has a bad price.`);
  const card: Card = { id, name, number: asStr(raw.number), rarity: asStr(raw.rarity), price: price ?? null, owned: raw.owned };
  const page = asNum(raw.page); if (page != null) card.page = page;
  const slot = asNum(raw.slot); if (slot != null) card.slot = slot;
  const slotUpdatedAt = asStr(raw.slotUpdatedAt); if (slotUpdatedAt) card.slotUpdatedAt = slotUpdatedAt;
  const set = asStr(raw.set); if (set) card.set = set;
  const group = asStr(raw.group); if (group) card.group = group;
  const note = asStr(raw.note); if (note) card.note = note;
  const ownedUpdatedAt = asStr(raw.ownedUpdatedAt); if (ownedUpdatedAt) card.ownedUpdatedAt = ownedUpdatedAt;
  const ownedPrinting = asStr(raw.ownedPrinting); if (ownedPrinting) card.ownedPrinting = ownedPrinting;
  if (raw.ownedEdition === '1st' || raw.ownedEdition === 'unl' || raw.ownedEdition === 'le') card.ownedEdition = raw.ownedEdition;
  if (CONDITIONS.includes(raw.condition as CardCondition) && raw.condition !== 'NM') card.condition = raw.condition as CardCondition;
  const qty = asNum(raw.qty); if (qty != null && qty >= 1 && qty !== 1) card.qty = Math.floor(qty);
  const basis = asNum(raw.basis); if (basis != null && basis >= 0) card.basis = basis;
  const paid = asNum(raw.paid); if (paid != null && paid >= 0) card.paid = paid;
  const addedAt = asStr(raw.addedAt); if (addedAt) card.addedAt = addedAt;
  const extras = parseExtraOwned(raw.extraOwned);
  if (extras.length) card.extraOwned = extras;
  // Unshipped mid-dev values 'original' | '25th' were briefly used as printing ids.
  if (!card.ownedPrinting && (raw.ownedEdition === 'original' || raw.ownedEdition === '25th')) {
    card.ownedPrinting = raw.ownedEdition;
  }
  if (Array.isArray(raw.printings)) {
    const printings = [];
    for (const row of raw.printings) {
      if (!isRec(row)) continue;
      const id = asStr(row.id).trim();
      if (!id) continue;
      const price = row.price == null ? null : asNum(row.price);
      if (row.price != null && price == null) throw new Error(`${where} ("${name}") has a bad printing price.`);
      const rec: { id: string; label: string; number: string; rarity: string; price: number | null; price1st?: number | null; priceLe?: number | null } = { id, label: asStr(row.label), number: asStr(row.number), rarity: asStr(row.rarity), price: price ?? null };
      if ('price1st' in row) {
        const price1st = row.price1st == null ? null : asNum(row.price1st);
        if (row.price1st != null && price1st == null) throw new Error(`${where} ("${name}") has a bad 1st Edition price.`);
        rec.price1st = price1st ?? null;
      }
      if ('priceLe' in row) {
        const priceLe = row.priceLe == null ? null : asNum(row.priceLe);
        if (row.priceLe != null && priceLe == null) throw new Error(`${where} ("${name}") has a bad Limited Edition price.`);
        rec.priceLe = priceLe ?? null;
      }
      printings.push(rec);
    }
    if (printings.length) card.printings = printings;
  }
  // Keep fields a newer app version added (plain JSON values) so syncing through this version doesn't drop them.
  for (const [k, v] of Object.entries(raw)) {
    if (k in card || KNOWN_CARD_KEYS.has(k) || v == null) continue;
    if (['string', 'number', 'boolean'].includes(typeof v)) (card as unknown as Record<string, unknown>)[k] = v;
  }
  return card;
}

const KNOWN_CARD_KEYS = new Set(['extraOwned', 'id', 'name', 'number', 'rarity', 'price', 'owned', 'page', 'slot', 'slotUpdatedAt', 'set', 'group', 'note', 'ownedUpdatedAt', 'ownedPrinting', 'ownedEdition', 'condition', 'qty', 'basis', 'paid', 'addedAt', 'printings']);

function parseReported(raw: unknown): SheetReported | undefined {
  if (!isRec(raw)) return undefined;
  const r: SheetReported = {};
  if (asNum(raw.total) != null) r.total = asNum(raw.total);
  if (asNum(raw.owned) != null) r.owned = asNum(raw.owned);
  if (asNum(raw.cost) != null) r.cost = asNum(raw.cost);
  if (asNum(raw.value) != null) r.value = asNum(raw.value);
  return r;
}

function parseCollection(raw: unknown, index: number): Collection {
  const where = `Collection ${index + 1}`;
  if (!isRec(raw)) throw new Error(`${where} is not an object.`);
  const id = asStr(raw.id).trim();
  const name = asStr(raw.name).trim();
  if (!id) throw new Error(`${where} is missing an id.`);
  if (!name) throw new Error(`${where} is missing a name.`);
  if (raw.kind !== 'set' && raw.kind !== 'binder' && raw.kind !== 'custom') throw new Error(`${where} ("${name}") has an invalid type.`);
  if (!Array.isArray(raw.cards)) throw new Error(`${where} ("${name}") is missing a cards list.`);
  const col: Collection = {
    id, name, kind: raw.kind, source: asStr(raw.source) || name,
    cards: raw.cards.map((c, i) => parseCard(c, `${where} ("${name}"), card ${i + 1}`)),
  };
  const desc = asStr(raw.description); if (desc) col.description = desc;
  const setCode = asStr(raw.setCode); if (setCode) col.setCode = setCode;
  const noteLabel = asStr(raw.noteLabel); if (noteLabel) col.noteLabel = noteLabel;
  const trunk = asStr(raw.trunk); if (trunk) col.trunk = trunk;
  const pages = asStr(raw.pages); if (pages) col.pages = pages;
  const reported = parseReported(raw.reported); if (reported) col.reported = reported;
  if (raw.origin === 'import' || raw.origin === 'catalog' || raw.origin === 'custom') col.origin = raw.origin;
  if (raw.series === 'main' || raw.series === 'side') col.series = raw.series;
  const tcgDate = asStr(raw.tcgDate); if (tcgDate) col.tcgDate = tcgDate;
  const officialCount = asNum(raw.officialCount); if (officialCount != null) col.officialCount = officialCount;
  if (typeof raw.cardsLoaded === 'boolean') col.cardsLoaded = raw.cardsLoaded;
  if (raw.isNew === true) col.isNew = true;
  const updatedAt = asStr(raw.updatedAt); if (updatedAt) col.updatedAt = updatedAt;
  if (Array.isArray(raw.removed)) {
    col.removed = raw.removed.filter(isRec).map((r) => ({ key: asStr(r.key), at: asStr(r.at) })).filter((r) => r.key && r.at);
  }
  return col;
}

function parseTrunk(raw: unknown, index: number): Trunk {
  if (!isRec(raw)) throw new Error(`Trunk ${index + 1} is not an object.`);
  const name = asStr(raw.name).trim();
  if (!name) throw new Error(`Trunk ${index + 1} is missing a name.`);
  const sets = Array.isArray(raw.sets)
    ? raw.sets.filter(isRec).map((s) => ({ name: asStr(s.name), code: asStr(s.code) || undefined, pages: asStr(s.pages) || undefined })).filter((s) => s.name)
    : [];
  const t: Trunk = { name, sets };
  const description = asStr(raw.description); if (description) t.description = description;
  return t;
}

/** Parse and validate a CardVault JSON backup. Throws a readable error; never returns a partial object. */
export function parseBackup(raw: unknown): AppData {
  if (!isRec(raw)) throw new Error('That file is not a CardVault backup.');
  if (raw.version !== 1) throw new Error('That backup is a different version (need version 1).');
  if (!Array.isArray(raw.collections)) throw new Error('That file is not a CardVault backup (missing collections).');
  if (raw.trunks != null && !Array.isArray(raw.trunks)) throw new Error('That backup has an invalid trunks list.');
  const collections = raw.collections.map(parseCollection);
  const trunks = Array.isArray(raw.trunks) ? raw.trunks.map(parseTrunk) : [];
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString();
  const data: AppData = { version: 1, collections, trunks, updatedAt };
  const lastExportAt = asStr(raw.lastExportAt); if (lastExportAt) data.lastExportAt = lastExportAt;
  if (Array.isArray(raw.trashed)) {
    data.trashed = raw.trashed.filter(isRec).map((r) => ({ id: asStr(r.id), at: asStr(r.at) })).filter((r) => r.id && r.at);
  }
  const gainsSince = asStr(raw.gainsSince); if (gainsSince) data.gainsSince = gainsSince;
  const snapshots = parseSnapshots(raw.snapshots); if (snapshots.length) data.snapshots = snapshots;
  const marks = parseMarks(raw.priceMarks); if (marks.length) data.priceMarks = marks;
  const wishlist = parseWishlist(raw.wishlist); if (wishlist.length) data.wishlist = wishlist;
  const boxChecks = parseBoxChecks(raw.boxChecks); if (boxChecks.length) data.boxChecks = boxChecks;
  const browse = parseBrowse(raw.browse); if (browse) data.browse = browse;
  if (typeof raw.azOnlyMigratedAt === 'string' && raw.azOnlyMigratedAt) data.azOnlyMigratedAt = raw.azOnlyMigratedAt;
  if (typeof raw.azRetailSeededAt === 'string' && raw.azRetailSeededAt) data.azRetailSeededAt = raw.azRetailSeededAt;
  if (Array.isArray(raw.azOnlySetCodes)) data.azOnlySetCodes = raw.azOnlySetCodes.filter((c: unknown): c is string => typeof c === 'string' && !!c.trim());
  return data;
}


/* 1.0.3 optional sections. Bad rows are skipped (never fail the whole file), so old and new files both load. */
function parseSnapshots(raw: unknown): WorthSnapshot[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRec).flatMap((r) => {
    const date = asStr(r.date), worth = asNum(r.worth);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || worth == null) return [];
    const snap: WorthSnapshot = { date, worth, owned: asNum(r.owned) ?? 0, at: asStr(r.at) || `${date}T00:00:00.000Z` };
    const basis = asNum(r.basis); if (basis != null) snap.basis = basis;
    const gain = asNum(r.gain); if (gain != null) snap.gain = gain;
    return [snap];
  });
}

function parseMarks(raw: unknown): PriceMark[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRec).flatMap((r) => {
    const date = asStr(r.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isRec(r.prices)) return [];
    const prices: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.prices)) { const n = asNum(v); if (n != null) prices[k] = n; }
    return [{ date, prices }];
  });
}

function parseWishlist(raw: unknown): WishItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRec).flatMap((r) => {
    const id = asStr(r.id), name = asStr(r.name).trim(), target = asNum(r.target);
    if (!id || !name || target == null) return [];
    const edition = r.edition === '1st' || r.edition === 'unl' || r.edition === 'le' ? r.edition : 'any';
    const item: WishItem = { id, name, setCode: asStr(r.setCode), rarity: asStr(r.rarity), edition, target, addedAt: asStr(r.addedAt), updatedAt: asStr(r.updatedAt) };
    if (r.deleted === true) item.deleted = true;
    return [item];
  });
}

function parseBoxChecks(raw: unknown): BoxCheck[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRec).flatMap((r) => {
    const id = asStr(r.id), setName = asStr(r.setName).trim(), paid = asNum(r.paid);
    if (!id || !setName || paid == null) return [];
    const pulls = (Array.isArray(r.pulls) ? r.pulls : []).filter(isRec)
      .map((p) => ({ name: asStr(p.name), number: asStr(p.number), rarity: asStr(p.rarity), price: asNum(p.price) ?? null }))
      .filter((p) => p.name);
    const box: BoxCheck = { id, setName, paid, pulls, at: asStr(r.at), updatedAt: asStr(r.updatedAt) };
    if (r.deleted === true) box.deleted = true;
    return [box];
  });
}

const BROWSE_SORTS = new Set(['newest', 'oldest', 'az', 'most', 'least', 'value', 'opened']);
const BROWSE_VIEWS = new Set(['grid', 'list']);
function parseBrowse(raw: unknown): BrowsePrefs | undefined {
  if (!isRec(raw)) return undefined;
  const out: BrowsePrefs = {};
  const sort = asStr(raw.sort);
  if (BROWSE_SORTS.has(sort)) out.sort = sort as BrowseSort;
  const view = asStr(raw.view);
  if (BROWSE_VIEWS.has(view)) out.view = view as BrowseView;
  if (Array.isArray(raw.pins)) out.pins = raw.pins.map((x) => asStr(x)).filter(Boolean);
  if (Array.isArray(raw.recents)) {
    out.recents = raw.recents.filter(isRec).map((r) => ({ id: asStr(r.id), at: asStr(r.at) })).filter((r) => r.id && r.at).slice(0, 5);
  }
  return out.sort || out.view || out.pins?.length || out.recents?.length ? out : undefined;
}


/** Backup / export payload: drop rebuildable printings and empty leftover trunks. */
export function backupDocument(data: AppData): AppData {
  const slim = stripPrintings(data);
  return { ...slim, trunks: pruneEmptyTrunks(slim.trunks, slim.collections) };
}
