import { useSyncExternalStore } from 'react';

/** How many price hydrations are running. The dashboard shows current totals plus "Updating prices…". */
let busy = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export async function trackPrices<T>(work: Promise<T>): Promise<T> {
  busy++; emit();
  try { return await work; } finally { busy--; emit(); }
}

export function pricesBusyNow(): boolean { return busy > 0; }

export function usePricesUpdating(): boolean {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => busy > 0);
}
