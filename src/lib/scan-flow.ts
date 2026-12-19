import type { Card, CardPrinting, Collection } from './types';
import { samePrintingId } from './rarity';
import { ygoPrintingId } from './printings';
import { printingsForScan } from './set-code-scan';
import { rowOwnsRarity, supportsExtraOwned } from './extra-owned';

/** The Android app's camera bridge (see ScanBridge.kt). Missing in a normal browser. */
export interface ScanNative { start: () => void }
export type CvWindow = Window & { CardVaultScan?: ScanNative };
export const nativeScan = (): ScanNative | undefined => (typeof window === 'undefined' ? undefined : (window as CvWindow).CardVaultScan);

/** Ask the app shell to open the camera again. False when there is no camera (browser). */
export function openCamera(): boolean {
  const n = nativeScan();
  if (!n) return false;
  n.start();
  return true;
}

/** One collection row that can take the scanned printing. */
export interface ScanTarget { col: Collection; card: Card }

/** Rows that can be marked for this card with this set code: plain set rows whose own number is the code. */
export function scanTargets(name: string, code: string, collections: Collection[]): ScanTarget[] {
  const n = name.toLowerCase();
  return collections.flatMap((col) => col.cards
    .filter((c) => c.name.toLowerCase() === n && supportsExtraOwned(col) && c.number.toUpperCase() === code.toUpperCase())
    .map((card) => ({ col, card })));
}

export interface ScanVersion { id: string; rarity: string; setCode: string; setName: string; price: number | null; price1st?: number | null; priceLe?: number | null }

/** The versions (rarities, Extended Art included) this scanned set code has, from the card's printings, plus any the row lists itself. */
export function scanVersions(code: string, printings: Array<{ setName: string; setCode: string; rarity: string; price: number | null; price1st?: number | null; priceLe?: number | null }>, rowPrintings: CardPrinting[] = []): ScanVersion[] {
  const out: ScanVersion[] = [];
  const add = (v: ScanVersion) => { if (!out.some((o) => samePrintingId(o.id, v.id))) out.push(v); };
  for (const p of printingsForScan(printings, code)) add({ id: ygoPrintingId(p.setCode, p.rarity), rarity: p.rarity, setCode: p.setCode, setName: p.setName, price: p.price, price1st: p.price1st, priceLe: p.priceLe });
  for (const p of rowPrintings.filter((p) => p.number.toUpperCase() === code.toUpperCase())) add({ id: ygoPrintingId(p.number, p.rarity), rarity: p.rarity, setCode: p.number, setName: p.label, price: p.price, price1st: p.price1st, priceLe: p.priceLe });
  return out;
}

export const targetOwnsVersion = (t: ScanTarget, v: ScanVersion): boolean => rowOwnsRarity(t.card, v.id);

export const asPrinting = (v: ScanVersion): CardPrinting => ({ id: v.id, label: v.setName, number: v.setCode, rarity: v.rarity, price: v.price, price1st: v.price1st ?? null, priceLe: v.priceLe ?? null });

/** Toast shown after a scan marks something, with Undo. */
export interface ScanToast { text: string; undo?: () => void }
let toast: ScanToast | null = null;
const listeners = new Set<() => void>();
export const scanToast = {
  get: () => toast,
  set(t: ScanToast | null) { toast = t; listeners.forEach((l) => l()); },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};

/** The scan panel asks the scanner to open the camera again. */
export const REOPEN_CAMERA = 'cv-reopen-camera';
export function requestReopenCamera() { window.dispatchEvent(new Event(REOPEN_CAMERA)); }
