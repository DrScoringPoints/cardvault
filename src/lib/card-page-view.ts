import type { CardInfo } from './ygo';
import type { AllPrintingRow } from './all-printings';
import { isArtVariantRarity } from './tcgcsv';

/** vc51: what the card page hero is showing right now (a printing tile, an alt-art thumbnail, or the default art). */
export interface HeroSelection {
  /** Artwork index into info.imageIds. */
  art: number;
  /** Selected printing tile key, or '' when none is selected. */
  printingKey: string;
}

export const artUrl = (id: number, small = false) =>
  `https://images.ygoprodeck.com/images/cards${small ? '_small' : ''}/${id}.jpg`;

export const rowKeyOf = (r: Pick<AllPrintingRow, 'setCode' | 'rarity'>) => `${r.setCode}|${r.rarity}`;

/** Short rarity text for a 5-across phone tile. */
export function shortRarityLabel(rarity: string): string {
  const s = (rarity ?? '').replace(/\s+/g, ' ').trim();
  const variant = /\(([^()]*?(?:extended|alternate|alt) art)\)\s*$/i.exec(s);
  const base = variant ? s.slice(0, variant.index).trim() : s;
  const low = base.toLowerCase();
  let out: string;
  if (low.includes('quarter century')) out = 'QCR';
  else if (low.includes('starlight')) out = 'StR';
  else if (low.includes('ghost')) out = 'GR';
  else if (low.includes("collector")) out = 'CR';
  else if (low.includes('ultimate')) out = 'UtR';
  else if (low.includes('platinum secret')) out = 'PlScR';
  else if (low.includes('prismatic secret')) out = 'PScR';
  else if (low.includes('secret')) out = 'ScR';
  else if (low.startsWith('duel terminal')) {
    if (low.includes('normal parallel')) out = 'DT NPR';
    else if (low.includes('super parallel')) out = 'DT SPR';
    else if (low.includes('ultra parallel')) out = 'DT UPR';
    else if (low.includes('parallel')) out = 'DT PR';
    else out = 'DT';
  }
  else if (low.includes('ultra parallel')) out = 'UPR';
  else if (low.includes('ultra')) out = 'UR';
  else if (low.includes('super')) out = 'SR';
  else if (low === 'rare') out = 'R';
  else if (low.includes('common')) out = 'C';
  else out = base.replace(/\s*Rare$/i, '') || base;
  return out;
}

/** "Extended Art" / "Alt Art" / "Emblazoned Alt Art" when the rarity names an art variant, else ''. */
export function artVariantLabel(rarity: string): string {
  if (!isArtVariantRarity(rarity)) return '';
  const m = /\(([^()]*?)(?:extended|alternate|alt) art\)\s*$/i.exec(rarity ?? '');
  const prefix = (m?.[1] ?? '').trim();
  const kind = /extended/i.test(rarity) ? 'Extended Art' : 'Alt Art';
  return prefix ? `${prefix} ${kind}` : kind;
}

export interface StatChip { label: string; value: string }

/** Full stats for the top of the card page: Attribute, Level/Rank/Link, Type, ATK/DEF, Scale. */
export function cardStatChips(info: Pick<CardInfo, 'type' | 'race' | 'attribute' | 'level' | 'atk' | 'def' | 'linkval' | 'scale' | 'frameType' | 'typeline'>): StatChip[] {
  const chips: StatChip[] = [];
  const frame = (info.frameType ?? '').toLowerCase();
  const isMonster = /monster/i.test(info.type ?? '') || !!info.attribute;
  if (info.attribute) chips.push({ label: 'Attribute', value: info.attribute });
  if (frame === 'link' || info.linkval) chips.push({ label: 'Link', value: String(info.linkval ?? info.level ?? '') });
  else if (frame === 'xyz') { if (info.level) chips.push({ label: 'Rank', value: String(info.level) }); }
  else if (info.level) chips.push({ label: 'Level', value: String(info.level) });
  const monster = isMonster;
  if (monster) {
    const kinds = (info.typeline ?? []).filter((t) => !info.race || t.toLowerCase() !== info.race.toLowerCase());
    chips.push({ label: 'Type', value: kinds.length ? kinds.join(' / ') + ' Monster' : (info.type || 'Monster') });
    if (info.race) chips.push({ label: 'Race', value: info.race });
  } else {
    if (info.type) chips.push({ label: 'Type', value: info.type });
    if (info.race && info.race.toLowerCase() !== 'normal') chips.push({ label: 'Property', value: info.race });
  }
  if (info.atk != null) chips.push({ label: 'ATK', value: String(info.atk) });
  if (isMonster && frame !== 'link' && info.def != null) chips.push({ label: 'DEF', value: String(info.def) });
  if (info.scale != null) chips.push({ label: 'Scale', value: String(info.scale) });
  return chips;
}

export const PRINTINGS_PER_PAGE = 25;
export function pageCount(n: number, per = PRINTINGS_PER_PAGE): number {
  return Math.max(1, Math.ceil(n / per));
}
