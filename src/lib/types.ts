export type OwnedEdition = '1st' | 'unl' | 'le';

export interface CardPrinting {
  id: string;
  label: string;
  number: string;
  rarity: string;
  /** Unlimited TCGplayer market price when listed. */
  price: number | null;
  /** 1st Edition market price when tcgcsv lists one. Never invented. */
  price1st?: number | null;
  /** Limited Edition market price when tcgcsv lists one. Never invented. */
  priceLe?: number | null;
}

export interface Card {
  id: string;
  number: string; // set number / set code, e.g. "DEMO-EN001"
  name: string;
  rarity: string;
  price: number | null;
  owned: boolean;
  /** Which printing a tick refers to (family id or setCode|rarity). Inferred from the number when missing. */
  ownedPrinting?: string;
  /** Whether an owned card is 1st Edition, Limited Edition, or Unlimited. Missing means Unlimited. */
  ownedEdition?: OwnedEdition;
  /** Rebuildable list of printings (tcgcsv or YGOPRODeck). Not persisted in backups or sync. */
  printings?: CardPrinting[];
  page?: number;
  slot?: number;
  /** When page/slot last changed in the app. Last write wins on sync and reimport. */
  slotUpdatedAt?: string;
  set?: string; // printing / pack the card is tracked under
  group?: string; // section header the row sat under in the sheet
  note?: string; // "Other printings" / "Debut printing" / "Notes" column
  ownedUpdatedAt?: string; // ISO time of the last owned tick, for sync
  /** Condition of the owned copy. Missing means NM. Synced with the owned tick (ownedUpdatedAt). */
  condition?: CardCondition;
  /** Copies owned. Missing means 1. Synced with the owned tick (ownedUpdatedAt). */
  qty?: number;
  /** Cost basis for all owned copies (USD): what was paid, else market value when marked owned. Synced with the tick. */
  basis?: number;
  /** Price paid per copy, when entered. */
  paid?: number;
  /** When this card was marked owned (ISO). Missing for cards owned before 1.0.3. */
  addedAt?: string;
  /** Other rarities of this same set code that are owned, each with its own condition, copies, paid, date (1.0.5.8). The row's own owned fields above are the primary rarity and never change because of these. */
  extraOwned?: ExtraOwned[];
}

/** One more owned rarity of the row's set code. `deleted` keeps a removed entry as a tombstone so a sync does not bring it back. */
export interface ExtraOwned {
  ownedPrinting: string;
  ownedEdition?: OwnedEdition;
  condition?: CardCondition;
  qty?: number;
  basis?: number;
  paid?: number;
  addedAt?: string;
  updatedAt?: string;
  deleted?: boolean;
  /** vc65: this extra rarity is owned on purpose next to the others ("Keep both", or an A-Z cleanup that moved another rarity here). */
  keepBoth?: boolean;
}

/** Fields that belong to the owned copy and travel together through sync and list reloads. */
export const OWNED_FIELDS = ['owned', 'ownedUpdatedAt', 'ownedPrinting', 'ownedEdition', 'condition', 'qty', 'basis', 'paid', 'addedAt', 'extraOwned'] as const;
export function pickOwned(c: Card): Partial<Card> {
  const out: Record<string, unknown> = {};
  for (const k of OWNED_FIELDS) out[k] = c[k];
  return out as Partial<Card>;
}

export type CardCondition = 'NM' | 'LP' | 'MP' | 'HP' | 'DMG';
export const CONDITIONS: CardCondition[] = ['NM', 'LP', 'MP', 'HP', 'DMG'];

export interface SheetReported {
  total?: number;
  owned?: number;
  cost?: number;
  value?: number;
}

export interface Collection {
  id: string;
  name: string;
  kind: 'set' | 'binder' | 'custom';
  source: string; // tab / file the data came from
  description?: string;
  setCode?: string;
  noteLabel?: string;
  trunk?: string; // trunk volume this set lives in (from the Trunks tab)
  pages?: string; // binder pages inside that trunk
  reported?: SheetReported; // numbers the sheet itself printed, for cross-checking
  origin?: 'import' | 'catalog' | 'custom';
  series?: 'main' | 'side';
  tcgDate?: string;
  officialCount?: number;
  cardsLoaded?: boolean; // false: catalog placeholder, card list not fetched yet
  isNew?: boolean;
  updatedAt?: string;
  removed?: { key: string; at: string }[]; // cards removed from this binder/custom list, for sync
  cards: Card[];
}

export interface Trunk {
  name: string;
  description?: string;
  sets: { name: string; code?: string; pages?: string }[];
}

export interface AppData {
  version: 1;
  collections: Collection[];
  trunks: Trunk[];
  updatedAt: string;
  lastExportAt?: string;
  trashed?: { id: string; at: string }[]; // deleted collections, for sync
  /** vc62: set codes that live in Special Binder (A-Z) instead of their own set (starts with MAMO). */
  azOnlySetCodes?: string[];
  /** vc63: when the A-Z-only sets were first moved into Special Binder (A-Z). Never moves later. */
  azOnlyMigratedAt?: string;
  /** vc67: when the 275 missing retail cards were first seeded into Special Binder (A-Z). Never moves later. */
  azRetailSeededAt?: string;
  /** 1.0.3: day gains tracking started; cards owned before then got today's market value as their basis. */
  gainsSince?: string;
  /** 1.0.3: daily collection-worth history (one row per local day). */
  snapshots?: WorthSnapshot[];
  /** 1.0.3: per-card owned prices captured on up to 3 recent days, for movers. */
  priceMarks?: PriceMark[];
  /** 1.0.3: cards wanted at a target price. Deleted rows stay as tombstones for sync. */
  wishlist?: WishItem[];
  /** 1.0.3: "Box Check" fun page history (pull value vs price paid). Not part of worth or cost basis. */
  boxChecks?: BoxCheck[];
  /** 1.0.4: Collections page sort, view, pins and recents (synced). */
  browse?: BrowsePrefs;
}

export type BrowseSort = 'newest' | 'oldest' | 'az' | 'most' | 'least' | 'value' | 'opened';
export type BrowseView = 'grid' | 'list';
export interface BrowsePrefs {
  sort?: BrowseSort;
  view?: BrowseView;
  pins?: string[];
  recents?: { id: string; at: string }[];
}

export interface BoxPull { name: string; number: string; rarity: string; price: number | null }
export interface BoxCheck { id: string; setName: string; paid: number; pulls: BoxPull[]; at: string; updatedAt: string; deleted?: boolean }

/** basis = total cost basis of the cards counted in worth, so gain = worth - basis (additions don't count as gains). */
export interface WorthSnapshot { date: string; worth: number; owned: number; at: string; basis?: number; gain?: number }
export interface PriceMark { date: string; prices: Record<string, number> }

export interface WishItem {
  id: string;
  name: string;
  /** Set code of the preferred printing; empty = any printing. */
  setCode: string;
  rarity: string;
  edition: '1st' | 'unl' | 'le' | 'any';
  target: number;
  addedAt: string;
  updatedAt: string;
  deleted?: boolean;
}

export const emptyData = (): AppData => ({ version: 1, collections: [], trunks: [], updatedAt: new Date().toISOString() });

export interface Stats {
  total: number;
  owned: number;
  pct: number;
  value: number; // price of every card
  ownedValue: number;
  cost: number; // low end (or the only figure) of cards still needed
  costHigh: number;
  costRanged: boolean;
  costMissing: number;
  costIncludesFirstEdition: boolean;
  ownedFirstFallback: number;
}

/** Does the row have any owned rarity (primary or extra)? */
export const rowAnyOwned = (card: Card): boolean => card.owned || (card.extraOwned ?? []).some((e) => !e.deleted);

