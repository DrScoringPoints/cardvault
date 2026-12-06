export interface Card {
  id: string;
  number: string; // set number / set code, e.g. "DEMO-EN001"
  name: string;
  rarity: string;
  price: number | null;
  owned: boolean;
  page?: number;
  slot?: number;
  set?: string; // printing / pack the card is tracked under
  group?: string; // section header the row sat under in the sheet
  note?: string; // "Other printings" / "Debut printing" / "Notes" column
  ownedUpdatedAt?: string; // ISO time of the last owned tick, for sync
}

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
  removed?: { key: string; at: string }[]; // removed custom cards, for sync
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
}

export const emptyData = (): AppData => ({ version: 1, collections: [], trunks: [], updatedAt: new Date().toISOString() });

export interface Stats {
  total: number;
  owned: number;
  pct: number;
  value: number; // price of every card
  ownedValue: number;
  cost: number; // price of cards still needed
}
