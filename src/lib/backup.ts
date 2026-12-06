import type { AppData, Card, Collection, SheetReported, Trunk } from './types';

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const asStr = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : v == null ? fallback : String(v));
const asNum = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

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
  const set = asStr(raw.set); if (set) card.set = set;
  const group = asStr(raw.group); if (group) card.group = group;
  const note = asStr(raw.note); if (note) card.note = note;
  const ownedUpdatedAt = asStr(raw.ownedUpdatedAt); if (ownedUpdatedAt) card.ownedUpdatedAt = ownedUpdatedAt;
  return card;
}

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
  return data;
}
