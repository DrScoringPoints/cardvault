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
  ALIN: { code: 'ALIN', monster: 'Allied Code Talker @Ignister', url: VAULT_CHIBI_URLS.ALIN },
  ANGU: { code: 'ANGU', monster: 'Ursarctic Septentrion', url: VAULT_CHIBI_URLS.ANGU },
  BETB: { code: 'BETB', monster: 'Red-Eyes Black Dragon Exceed', url: VAULT_CHIBI_URLS.BETB },
  BLZD: { code: 'BLZD', monster: 'The Crimson King', url: VAULT_CHIBI_URLS.BLZD },
  BPRO: { code: 'BPRO', monster: 'Borrelshroud Dragon', url: VAULT_CHIBI_URLS.BPRO },
  CORI: { code: 'CORI', monster: 'Magician of Dark Chaos - Black Chaos', url: VAULT_CHIBI_URLS.CORI },
  DOOD: { code: 'DOOD', monster: 'D/D/D/D Dimensional King Arc Crisis', url: VAULT_CHIBI_URLS.DOOD },
  DUAD: { code: 'DUAD', monster: 'Number F0: Utopic Future Zexal', url: VAULT_CHIBI_URLS.DUAD },
  JUSH: { code: 'JUSH', monster: 'K9-17 "Ripper"', url: VAULT_CHIBI_URLS.JUSH },
  MAMA: { code: 'MAMA', monster: 'Witchcrafter Vice-Madame', url: VAULT_CHIBI_URLS.MAMA },
  MAMO: { code: 'MAMO', monster: "Dark Magician, the Pharaoh's Servant", url: VAULT_CHIBI_URLS.MAMO },
  MAMS: { code: 'MAMS', monster: 'Crimson Dragon Quetzalcoatl', url: VAULT_CHIBI_URLS.MAMS },
  MZMI: { code: 'MZMI', monster: 'Ultimate Flame Swordsman', url: VAULT_CHIBI_URLS.MZMI },
  MZMU: { code: 'MZMU', monster: 'Uria, Lord of Searing Flames', url: VAULT_CHIBI_URLS.MZMU },
  PHHY: { code: 'PHHY', monster: 'Number C62: Neo Galaxy-Eyes Prime Photon Dragon', url: VAULT_CHIBI_URLS.PHHY },
  SPWA: { code: 'SPWA', monster: 'The Weather Painter Rainbow', url: VAULT_CHIBI_URLS.SPWA },
  SUDA: { code: 'SUDA', monster: 'Evil HERO Neos Lord', url: VAULT_CHIBI_URLS.SUDA },
  VASM: { code: 'VASM', monster: 'Mementoal Tecuhtlica - Combined Creation', url: VAULT_CHIBI_URLS.VASM },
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
/**
 * vc38: fixed signature art per set, so price or rarity changes can't swap the tile's card.
 * CRV (Cybernetic Revolution) shows Cyber End Dragon (1546123, CRV-EN036), never Power Bond.
 */
export const SET_SIGNATURE_ART: Record<string, { id: number; name: string }> = {
  CRV: { id: 1546123, name: 'Cyber End Dragon' },
};

export function getFixedSignatureArt(setCode?: string | null): { id: number; name: string } | null {
  if (!setCode) return null;
  return SET_SIGNATURE_ART[setCode.toUpperCase().split('-')[0].trim()] ?? null;
}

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
