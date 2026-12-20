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
  CRV: { code: 'CRV', monster: 'Cyber End Dragon', url: VAULT_CHIBI_URLS.CRV },
  LOB: { code: 'LOB', monster: 'Blue-Eyes White Dragon', url: VAULT_CHIBI_URLS.LOB },
  SRL: { code: 'SRL', monster: 'Relinquished', url: VAULT_CHIBI_URLS.SRL },
  MRL: { code: 'MRL', monster: 'Relinquished', url: VAULT_CHIBI_URLS.SRL },
  IOC: { code: 'IOC', monster: 'Black Luster Soldier - Envoy of the Beginning', url: VAULT_CHIBI_URLS.IOC },
  COTD: { code: 'COTD', monster: 'Firewall Dragon', url: VAULT_CHIBI_URLS.COTD },
  INFO: { code: 'INFO', monster: 'The Unstoppable Exodia Incarnate', url: VAULT_CHIBI_URLS.INFO },
  TAMA: { code: 'TAMA', monster: 'Lovely Labrynth of the Silver Castle', url: VAULT_CHIBI_URLS.TAMA },
  MRD: { code: 'MRD', monster: 'Black Skull Dragon', url: VAULT_CHIBI_URLS.MRD },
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
  MZMU: { code: 'MZMU', monster: 'Pumpking the Great Ghost King', url: VAULT_CHIBI_URLS.MZMU },
  PHHY: { code: 'PHHY', monster: 'Number C62: Neo Galaxy-Eyes Prime Photon Dragon', url: VAULT_CHIBI_URLS.PHHY },
  SPWA: { code: 'SPWA', monster: 'The Weather Painter Rainbow', url: VAULT_CHIBI_URLS.SPWA },
  SUDA: { code: 'SUDA', monster: 'Evil HERO Neos Lord', url: VAULT_CHIBI_URLS.SUDA },
  // vc39: GX little monster icons locked in (Devin 4:02 PM CT Dec 19 2026: "You can lock those in")
  EEN: { code: 'EEN', monster: 'Elemental HERO Shining Flare Wingman', url: VAULT_CHIBI_URLS.EEN },
  SOI: { code: 'SOI', monster: 'Raviel, Lord of Phantasms', url: VAULT_CHIBI_URLS.SOI },
  EOJ: { code: 'EOJ', monster: 'Elemental HERO Shining Phoenix Enforcer', url: VAULT_CHIBI_URLS.EOJ },
  POTD: { code: 'POTD', monster: 'Elemental HERO Dark Neos', url: VAULT_CHIBI_URLS.POTD },
  CDIP: { code: 'CDIP', monster: 'Cyberdark Dragon', url: VAULT_CHIBI_URLS.CDIP },
  STON: { code: 'STON', monster: 'Elemental HERO Air Neos', url: VAULT_CHIBI_URLS.STON },
  FOTB: { code: 'FOTB', monster: 'Volcanic Doomfire', url: VAULT_CHIBI_URLS.FOTB },
  TAEV: { code: 'TAEV', monster: 'Rainbow Dragon', url: VAULT_CHIBI_URLS.TAEV },
  GLAS: { code: 'GLAS', monster: 'Elemental HERO Chaos Neos', url: VAULT_CHIBI_URLS.GLAS },
  PTDN: { code: 'PTDN', monster: 'Yubel - The Ultimate Nightmare', url: VAULT_CHIBI_URLS.PTDN },
  LODT: { code: 'LODT', monster: 'Honest', url: VAULT_CHIBI_URLS.LODT },
  VASM: { code: 'VASM', monster: 'Mementoal Tecuhtlica - Combined Creation', url: VAULT_CHIBI_URLS.VASM },
  // vc40: DM little monster icons accepted by Devin (4:46 PM CT "The other ones you updated work"; 4:48 PM CT "Yes good")
  DCR: { code: 'DCR', monster: 'Exodia Necross', url: VAULT_CHIBI_URLS.DCR },
  LON: { code: 'LON', monster: 'Dark Necrofear', url: VAULT_CHIBI_URLS.LON },
  RDS: { code: 'RDS', monster: 'The Creator', url: VAULT_CHIBI_URLS.RDS },
  PGD: { code: 'PGD', monster: 'Helpoemer', url: VAULT_CHIBI_URLS.PGD },
  // vc41: 5D'S little monster icons locked in (Devin 5:12 PM CT Dec 19 2026: "Better. Lets lock in and move on to next sets"; PHSW r2 approved 5:19 PM CT "Ok thats fine")
  TDGS: { code: 'TDGS', monster: 'Stardust Dragon', url: VAULT_CHIBI_URLS.TDGS },
  CSOC: { code: 'CSOC', monster: 'Black Rose Dragon', url: VAULT_CHIBI_URLS.CSOC },
  CRMS: { code: 'CRMS', monster: 'Red Dragon Archfiend/Assault Mode', url: VAULT_CHIBI_URLS.CRMS },
  RGBT: { code: 'RGBT', monster: 'Power Tool Dragon', url: VAULT_CHIBI_URLS.RGBT },
  ANPR: { code: 'ANPR', monster: 'Ancient Fairy Dragon', url: VAULT_CHIBI_URLS.ANPR },
  SOVR: { code: 'SOVR', monster: 'Majestic Star Dragon', url: VAULT_CHIBI_URLS.SOVR },
  ABPF: { code: 'ABPF', monster: 'Majestic Red Dragon', url: VAULT_CHIBI_URLS.ABPF },
  TSHD: { code: 'TSHD', monster: 'Black-Winged Dragon', url: VAULT_CHIBI_URLS.TSHD },
  STOR: { code: 'STOR', monster: 'Odin, Father of the Aesir', url: VAULT_CHIBI_URLS.STOR },
  EXVC: { code: 'EXVC', monster: 'Junk Berserker', url: VAULT_CHIBI_URLS.EXVC },
  GENF: { code: 'GENF', monster: 'Number 17: Leviathan Dragon', url: VAULT_CHIBI_URLS.GENF },
  PHSW: { code: 'PHSW', monster: 'Galaxy-Eyes Photon Dragon', url: VAULT_CHIBI_URLS.PHSW },
  // vc42: remaining reviewed little monster drafts locked in (Devin 5:42 PM CT Dec 19 2026: "lock everyone else")
  JOTL: { code: 'JOTL', monster: 'Number C39: Utopia Ray Victory', url: VAULT_CHIBI_URLS.JOTL },
  LOD: { code: 'LOD', monster: 'Dark Ruler Ha Des', url: VAULT_CHIBI_URLS.LOD },
  DRLG: { code: 'DRLG', monster: 'Dark Magician Girl the Dragon Knight', url: VAULT_CHIBI_URLS.DRLG },
  AST: { code: 'AST', monster: 'Archlord Zerato', url: VAULT_CHIBI_URLS.AST },
  FET: { code: 'FET', monster: 'Sacred Phoenix of Nephthys', url: VAULT_CHIBI_URLS.FET },
  MFC: { code: 'MFC', monster: 'Dark Paladin', url: VAULT_CHIBI_URLS.MFC },
  SOD: { code: 'SOD', monster: 'Horus the Black Flame Dragon LV8', url: VAULT_CHIBI_URLS.SOD },
  TLM: { code: 'TLM', monster: 'Ancient Gear Golem', url: VAULT_CHIBI_URLS.TLM },
  ORCS: { code: 'ORCS', monster: 'Number C39: Utopia Ray', url: VAULT_CHIBI_URLS.ORCS },
  GAOV: { code: 'GAOV', monster: 'Neo Galaxy-Eyes Photon Dragon', url: VAULT_CHIBI_URLS.GAOV },
  REDU: { code: 'REDU', monster: 'Heroic Champion - Excalibur', url: VAULT_CHIBI_URLS.REDU },
  ABYR: { code: 'ABYR', monster: 'Number C32: Shark Drake Veiss', url: VAULT_CHIBI_URLS.ABYR },
  CBLZ: { code: 'CBLZ', monster: 'Number 92: Heart-eartH Dragon', url: VAULT_CHIBI_URLS.CBLZ },
  LTGY: { code: 'LTGY', monster: 'Number 107: Galaxy-Eyes Tachyon Dragon', url: VAULT_CHIBI_URLS.LTGY },
  NUMH: { code: 'NUMH', monster: 'Number 54: Lion Heart', url: VAULT_CHIBI_URLS.NUMH },
  SHSP: { code: 'SHSP', monster: 'Number C96: Dark Storm', url: VAULT_CHIBI_URLS.SHSP },
  WGRT: { code: 'WGRT', monster: 'Majestic Mech - Goryu', url: VAULT_CHIBI_URLS.WGRT },
  LVAL: { code: 'LVAL', monster: 'Number C101: Silent Honor DARK', url: VAULT_CHIBI_URLS.LVAL },
  PRIO: { code: 'PRIO', monster: 'Number 62: Galaxy-Eyes Prime Photon Dragon', url: VAULT_CHIBI_URLS.PRIO },
  DREV: { code: 'DREV', monster: 'Dragon Knight Draco-Equiste', url: VAULT_CHIBI_URLS.DREV },
  STBL: { code: 'STBL', monster: 'Shooting Star Dragon', url: VAULT_CHIBI_URLS.STBL },
  // vc43: PGLD Slifer the Sky Dragon r3 (Devin 5:52 PM CT Dec 19 2026: "PGLD r3 looks good")
  PGLD: { code: 'PGLD', monster: 'Slifer the Sky Dragon', url: VAULT_CHIBI_URLS.PGLD },
  // vc44: 22 ARC-V little monster icons (Devin 6:27 PM CT Dec 19 2026: "Better, dark rebellion xyz dragon is a little close to red eyes exceed but otherwise the other ones ill take"); NECH r2 redone to stand apart from BETB
  DUEA: { code: 'DUEA', monster: "Odd-Eyes Pendulum Dragon", url: VAULT_CHIBI_URLS.DUEA },
  NECH: { code: 'NECH', monster: "Dark Rebellion Xyz Dragon", url: VAULT_CHIBI_URLS.NECH },
  SECE: { code: 'SECE', monster: "Rune-Eyes Pendulum Dragon", url: VAULT_CHIBI_URLS.SECE },
  THSF: { code: 'THSF', monster: "Nekroz of Trishula", url: VAULT_CHIBI_URLS.THSF },
  CROS: { code: 'CROS', monster: "Clear Wing Synchro Dragon", url: VAULT_CHIBI_URLS.CROS },
  DRL2: { code: 'DRL2', monster: "Mirror Force Dragon", url: VAULT_CHIBI_URLS.DRL2 },
  CORE: { code: 'CORE', monster: "Odd-Eyes Rebellion Dragon", url: VAULT_CHIBI_URLS.CORE },
  HSRD: { code: 'HSRD', monster: "Hot Red Dragon Archfiend Bane", url: VAULT_CHIBI_URLS.HSRD },
  DOCS: { code: 'DOCS', monster: "Scarlight Red Dragon Archfiend", url: VAULT_CHIBI_URLS.DOCS },
  BOSH: { code: 'BOSH', monster: "Enlightenment Paladin", url: VAULT_CHIBI_URLS.BOSH },
  WIRA: { code: 'WIRA', monster: "Raidraptor - Satellite Cannon Falcon", url: VAULT_CHIBI_URLS.WIRA },
  SHVI: { code: 'SHVI', monster: "Crystal Wing Synchro Dragon", url: VAULT_CHIBI_URLS.SHVI },
  TDIL: { code: 'TDIL', monster: "Nirvana High Paladin", url: VAULT_CHIBI_URLS.TDIL },
  DRL3: { code: 'DRL3', monster: "Number 100: Numeron Dragon", url: VAULT_CHIBI_URLS.DRL3 },
  INOV: { code: 'INOV', monster: "Starving Venom Fusion Dragon", url: VAULT_CHIBI_URLS.INOV },
  DESO: { code: 'DESO', monster: "Destiny HERO - Dystopia", url: VAULT_CHIBI_URLS.DESO },
  RATE: { code: 'RATE', monster: "Odd-Eyes Raging Dragon", url: VAULT_CHIBI_URLS.RATE },
  FUEN: { code: 'FUEN', monster: "Greedy Venom Fusion Dragon", url: VAULT_CHIBI_URLS.FUEN },
  DUSA: { code: 'DUSA', monster: "Dark Magician", url: VAULT_CHIBI_URLS.DUSA },
  MACR: { code: 'MACR', monster: "Supreme King Z-ARC", url: VAULT_CHIBI_URLS.MACR },
  PEVO: { code: 'PEVO', monster: "Astrograph Sorcerer", url: VAULT_CHIBI_URLS.PEVO },
  BLLR: { code: 'BLLR', monster: "Odd-Eyes Venom Dragon", url: VAULT_CHIBI_URLS.BLLR },
  // vc46: 22 VRAINS little monster icons (Devin 6:55 PM CT Dec 19 2026: "Good lock them all in"); DASA, BLRR, INCH, SAST, CYHO, IGAS, DANE, FLOD, EXFO, CIBR are the approved r2 redos
  CIBR: { code: 'CIBR', monster: "Borreload Dragon", url: VAULT_CHIBI_URLS.CIBR },
  EXFO: { code: 'EXFO', monster: "Excode Talker", url: VAULT_CHIBI_URLS.EXFO },
  FLOD: { code: 'FLOD', monster: "Topologic Trisbaena", url: VAULT_CHIBI_URLS.FLOD },
  DASA: { code: 'DASA', monster: "Dhampir Vampire Sheridan", url: VAULT_CHIBI_URLS.DASA },
  BLRR: { code: 'BLRR', monster: "Number 90: Galaxy-Eyes Photon Lord", url: VAULT_CHIBI_URLS.BLRR },
  CYHO: { code: 'CYHO', monster: "Cyberse Magician", url: VAULT_CHIBI_URLS.CYHO },
  SHVA: { code: 'SHVA', monster: "Ninja Grandmaster Saizo", url: VAULT_CHIBI_URLS.SHVA },
  SOFU: { code: 'SOFU', monster: "Cyberse Clock Dragon", url: VAULT_CHIBI_URLS.SOFU },
  HISU: { code: 'HISU', monster: "Nephthys, the Sacred Flame", url: VAULT_CHIBI_URLS.HISU },
  SAST: { code: 'SAST', monster: "Borreload Savage Dragon", url: VAULT_CHIBI_URLS.SAST },
  INCH: { code: 'INCH', monster: "Zerrziel, Ruler of the Evil Eyed", url: VAULT_CHIBI_URLS.INCH },
  DUPO: { code: 'DUPO', monster: "Number 39: Utopia", url: VAULT_CHIBI_URLS.DUPO },
  DANE: { code: 'DANE', monster: "Firewall eXceed Dragon", url: VAULT_CHIBI_URLS.DANE },
  BLHR: { code: 'BLHR', monster: "Number 97: Draglubion", url: VAULT_CHIBI_URLS.BLHR },
  RIRA: { code: 'RIRA', monster: "Borreload eXcharge Dragon", url: VAULT_CHIBI_URLS.RIRA },
  FIGA: { code: 'FIGA', monster: "Archfiend's Ascent", url: VAULT_CHIBI_URLS.FIGA },
  CHIM: { code: 'CHIM', monster: "Firewall Dragon Darkfluid", url: VAULT_CHIBI_URLS.CHIM },
  MYFI: { code: 'MYFI', monster: "House Dragonmaid", url: VAULT_CHIBI_URLS.MYFI },
  IGAS: { code: 'IGAS', monster: "Light Dragon @Ignister", url: VAULT_CHIBI_URLS.IGAS },
  DUOV: { code: 'DUOV', monster: "Ferocious Flame Swordsman", url: VAULT_CHIBI_URLS.DUOV },
  SESL: { code: 'SESL', monster: "Eldlich the Golden Lord", url: VAULT_CHIBI_URLS.SESL },
  ETCO: { code: 'ETCO', monster: "Accesscode Talker", url: VAULT_CHIBI_URLS.ETCO },
  // vc47: 16 Modern Batch 1 little monster icons (Devin Dec 19 2026: "Excellent icons"); BLTR, PHRE, WISU, BLGG, BLMR are the fixed drafts; GLVI is Cielo, the Veil of Raise Moon
  MZMC: { code: 'MZMC', monster: "Rampant Barrel Dragon", url: VAULT_CHIBI_URLS.MZMC },
  IMPH: { code: 'IMPH', monster: "The Winged Dragon of Ra, Sun God of Darkness", url: VAULT_CHIBI_URLS.IMPH },
  GLVI: { code: 'GLVI', monster: "Cielo, the Veil of Raise Moon", url: VAULT_CHIBI_URLS.GLVI },
  BLGG: { code: 'BLGG', monster: "Dark Magician Girl", url: VAULT_CHIBI_URLS.BLGG },
  PHRE: { code: 'PHRE', monster: "Enneacraft - Atori.MAR", url: VAULT_CHIBI_URLS.PHRE },
  BLMM: { code: 'BLMM', monster: "Elemental HERO Neos", url: VAULT_CHIBI_URLS.BLMM },
  MZTM: { code: 'MZTM', monster: "The Man with the Mark", url: VAULT_CHIBI_URLS.MZTM },
  CRBR: { code: 'CRBR', monster: "Ryzeal Detonator", url: VAULT_CHIBI_URLS.CRBR },
  ROTA: { code: 'ROTA', monster: "Number C32: Shark Drake LeVeiss", url: VAULT_CHIBI_URLS.ROTA },
  BLTR: { code: 'BLTR', monster: "Dragon Master Magia", url: VAULT_CHIBI_URLS.BLTR },
  LEDE: { code: 'LEDE', monster: "Gandora-G the Dragon of Destruction", url: VAULT_CHIBI_URLS.LEDE },
  PHNI: { code: 'PHNI', monster: "Yubel - The Loving Defender Forever", url: VAULT_CHIBI_URLS.PHNI },
  AGOV: { code: 'AGOV', monster: "Odd-Eyes Arcray Dragon", url: VAULT_CHIBI_URLS.AGOV },
  DUNE: { code: 'DUNE', monster: "Cosmic Quasar Dragon", url: VAULT_CHIBI_URLS.DUNE },
  BLMR: { code: 'BLMR', monster: "Extox Hydra", url: VAULT_CHIBI_URLS.BLMR },
  WISU: { code: 'WISU', monster: "Transcendosaurus Meteorus", url: VAULT_CHIBI_URLS.WISU },
  // vc48: 22 Modern Batch 2 little monster icons (all 22 approved; MAZE and PHRA are the r2 redos)
  CYAC: { code: 'CYAC', monster: "Albion the Sanctifire Dragon", url: VAULT_CHIBI_URLS.CYAC },
  MAZE: { code: 'MAZE', monster: "Baronne de Fleur", url: VAULT_CHIBI_URLS.MAZE },
  AMDE: { code: 'AMDE', monster: "Expurrely Noir", url: VAULT_CHIBI_URLS.AMDE },
  BLCR: { code: 'BLCR', monster: "Advanced Crystal Beast Sapphire Pegasus", url: VAULT_CHIBI_URLS.BLCR },
  DABL: { code: 'DABL', monster: "Kashtira Fenrir", url: VAULT_CHIBI_URLS.DABL },
  POTE: { code: 'POTE', monster: "Tearlaments Kitkallos", url: VAULT_CHIBI_URLS.POTE },
  DIFO: { code: 'DIFO', monster: "Psychic End Punisher", url: VAULT_CHIBI_URLS.DIFO },
  GFP2: { code: 'GFP2', monster: "Borrelend Dragon", url: VAULT_CHIBI_URLS.GFP2 },
  BACH: { code: 'BACH', monster: "Guardian Chimera", url: VAULT_CHIBI_URLS.BACH },
  GRCR: { code: 'GRCR', monster: "Ukiyoe-P.U.N.K. Amazing Dragon", url: VAULT_CHIBI_URLS.GRCR },
  BROL: { code: 'BROL', monster: "Evil HERO Malicious Bane", url: VAULT_CHIBI_URLS.BROL },
  BODE: { code: 'BODE', monster: "Destiny HERO - Destroyer Phoenix Enforcer", url: VAULT_CHIBI_URLS.BODE },
  DAMA: { code: 'DAMA', monster: "Shooting Majestic Star Dragon", url: VAULT_CHIBI_URLS.DAMA },
  KICO: { code: 'KICO', monster: "Arcana Triumph Joker", url: VAULT_CHIBI_URLS.KICO },
  LIOV: { code: 'LIOV', monster: "Albion the Branded Dragon", url: VAULT_CHIBI_URLS.LIOV },
  GFTP: { code: 'GFTP', monster: "Black Luster Soldier - Soldier of Chaos", url: VAULT_CHIBI_URLS.GFTP },
  BLVO: { code: 'BLVO', monster: "Underworld Goddess of the Closed World", url: VAULT_CHIBI_URLS.BLVO },
  GEIM: { code: 'GEIM', monster: "Drytron Meteonis Draconids", url: VAULT_CHIBI_URLS.GEIM },
  PHRA: { code: 'PHRA', monster: "Divine Arsenal AA-ZEUS - Sky Thunder", url: VAULT_CHIBI_URLS.PHRA },
  ROTD: { code: 'ROTD', monster: "Chaos Ruler, the Chaotic Magical Dragon", url: VAULT_CHIBI_URLS.ROTD },
  BLAR: { code: 'BLAR', monster: "Chaos Emperor, the Dragon of Armageddon", url: VAULT_CHIBI_URLS.BLAR },
  TOCH: { code: 'TOCH', monster: "Toon Black Luster Soldier", url: VAULT_CHIBI_URLS.TOCH },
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
