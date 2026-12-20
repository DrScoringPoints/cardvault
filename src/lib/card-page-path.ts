/** vc55: Card Page route for a card, optionally preselecting the printing (set code + rarity) it was tapped on. */
export function cardPagePath(name: string, code?: string, rarity?: string): string {
  const base = '/card/' + encodeURIComponent(name);
  const q = new URLSearchParams();
  if (code) q.set('code', code);
  if (code && rarity) q.set('rarity', rarity);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}
