import type { Collection, Card } from './types';
import { VAULT_CHIBI_URLS, VAULT_HERO_URL, VAULT_INTERIOR_URL } from './vault-art-assets';

export interface ChibiIconEntry {
  code: string;
  monster: string;
  url: string;
}

export const BUSTER_BLADER_HERO_URL = VAULT_HERO_URL;
export const VAULT_INTERIOR_BG_URL = VAULT_INTERIOR_URL;

/**
 * Platform-free floating PS2 Memory Card chibi figurine icons.
 */
export const VAULT_CHIBI_ICONS: Record<string, ChibiIconEntry> = {
  PSV: { code: 'PSV', monster: 'Jinzo', url: VAULT_CHIBI_URLS.PSV },
  LOB: { code: 'LOB', monster: 'Blue-Eyes White Dragon', url: VAULT_CHIBI_URLS.LOB },
  SRL: { code: 'SRL', monster: 'Relinquished', url: VAULT_CHIBI_URLS.SRL },
  MRL: { code: 'MRL', monster: 'Relinquished', url: VAULT_CHIBI_URLS.SRL },
  IOC: { code: 'IOC', monster: 'Black Luster Soldier - Envoy of the Beginning', url: VAULT_CHIBI_URLS.IOC },
  COTD: { code: 'COTD', monster: 'Firewall Dragon', url: VAULT_CHIBI_URLS.COTD },
  INFO: { code: 'INFO', monster: 'Exodia the Forbidden One', url: VAULT_CHIBI_URLS.INFO },
  TAMA: { code: 'TAMA', monster: 'Lovely Labrynth of the Silver Castle', url: VAULT_CHIBI_URLS.TAMA },
  MRD: { code: 'MRD', monster: 'Summoned Skull', url: VAULT_CHIBI_URLS.MRD },
};

export function vaultAssetUrl(relPath: string): string {
  if (relPath.includes('buster-blader-vault-hero')) return BUSTER_BLADER_HERO_URL;
  if (relPath.includes('vault-interior')) return VAULT_INTERIOR_BG_URL;
  const base = (import.meta.env?.BASE_URL ?? './').replace(/\/+$/, '');
  const clean = relPath.replace(/^\/+/, '');
  return base ? `${base}/${clean}` : `./${clean}`;
}

export function getChibiIconForSet(setCode?: string | null): ChibiIconEntry | null {
  if (!setCode) return null;
  const key = setCode.toUpperCase().split('-')[0].trim();
  return VAULT_CHIBI_ICONS[key] ?? null;
}

/**
 * Picks the best signature/cover card from a set for non-chibi PS2 tiles:
 * prefers highest-priced card, then Secret/Ultra/Quarter Century/Ghost/Starlight rares, else first card.
 */
export function pickSignatureCard(col: Collection): Card | null {
  if (!col.cards.length) return null;
  let best: Card | null = null;
  let bestScore = -1;
  for (let i = 0; i < col.cards.length; i++) {
    const c = col.cards[i];
    const price = c.price ?? 0;
    const rar = (c.rarity ?? '').toLowerCase();
    const rarBonus =
      rar.includes('quarter') || rar.includes('starlight') || rar.includes('ghost') ? 60 :
      rar.includes('secret') || rar.includes('ultimate') || rar.includes('collector') ? 40 :
      rar.includes('ultra') ? 25 :
      rar.includes('super') ? 10 : 0;
    const score = price + rarBonus;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best ?? col.cards[0];
}

export function ygoSmallImageUrl(cardId: number): string {
  return `https://images.ygoprodeck.com/images/cards_small/${cardId}.jpg`;
}

export function ygoCroppedImageUrl(cardId: number): string {
  return `https://images.ygoprodeck.com/images/cards_cropped/${cardId}.jpg`;
}

export function ygoFullImageUrl(cardId: number): string {
  return `https://images.ygoprodeck.com/images/cards/${cardId}.jpg`;
}
