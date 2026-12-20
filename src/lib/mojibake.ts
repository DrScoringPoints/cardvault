import type { AppData, Card, Collection, Trunk } from './types';
import { dedupeSetCollections } from './set-code-dedupe';

/**
 * Marks left when UTF-8 was read as Latin-1/Windows-1252:
 * · → Â·, – → â€“ (or â\u0080\u0093 from plain atob), and double-encoded forms.
 */
const MOJIBAKE_MARK = /Â·|â€“|â€”|â\u0080[\u0093\u0094]|Ã‚Â·|Ã¢â‚¬â€œ|Ã¢â‚¬â€/;

/** Map a Unicode code point back to a Windows-1252 / Latin-1 byte, if possible. */
function windows1252Byte(cp: number): number | undefined {
  if (cp <= 0xff) return cp;
  switch (cp) {
    case 0x20AC: return 0x80;
    case 0x201A: return 0x82;
    case 0x0192: return 0x83;
    case 0x201E: return 0x84;
    case 0x2026: return 0x85;
    case 0x2020: return 0x86;
    case 0x2021: return 0x87;
    case 0x02C6: return 0x88;
    case 0x2030: return 0x89;
    case 0x0160: return 0x8A;
    case 0x2039: return 0x8B;
    case 0x0152: return 0x8C;
    case 0x017D: return 0x8E;
    case 0x2018: return 0x91;
    case 0x2019: return 0x92;
    case 0x201C: return 0x93;
    case 0x201D: return 0x94;
    case 0x2022: return 0x95;
    case 0x2013: return 0x96;
    case 0x2014: return 0x97;
    case 0x02DC: return 0x98;
    case 0x2122: return 0x99;
    case 0x0161: return 0x9A;
    case 0x203A: return 0x9B;
    case 0x0153: return 0x9C;
    case 0x017E: return 0x9E;
    case 0x0178: return 0x9F;
    default: return undefined;
  }
}

function asWindows1252Bytes(s: string): Uint8Array | null {
  const out: number[] = [];
  for (const ch of s) {
    const b = windows1252Byte(ch.codePointAt(0)!);
    if (b == null) return null;
    out.push(b);
  }
  return Uint8Array.from(out);
}

/** Repair a single string if it contains the known mojibake marks. Leaves clean text alone. */
export function repairMojibakeString(s: string): string {
  if (!MOJIBAKE_MARK.test(s)) return s;
  let cur = s;
  for (let i = 0; i < 3; i++) {
    if (!MOJIBAKE_MARK.test(cur)) return cur;
    const bytes = asWindows1252Bytes(cur);
    if (!bytes) return cur;
    try {
      const next = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (next === cur) return cur;
      cur = next;
    } catch {
      return cur;
    }
  }
  return cur;
}

function fix(s: string | undefined, flag: { changed: boolean }): string | undefined {
  if (!s) return s;
  const n = repairMojibakeString(s);
  if (n !== s) flag.changed = true;
  return n;
}

function fixCard(c: Card, flag: { changed: boolean }): Card {
  const name = fix(c.name, flag)!;
  const note = fix(c.note, flag);
  const group = fix(c.group, flag);
  const set = fix(c.set, flag);
  const rarity = fix(c.rarity, flag);
  if (name === c.name && note === c.note && group === c.group && set === c.set && rarity === c.rarity) return c;
  return { ...c, name, rarity: rarity ?? '', note, group, set };
}

function fixCollection(c: Collection, flag: { changed: boolean }): Collection {
  const name = fix(c.name, flag)!;
  const description = fix(c.description, flag);
  const noteLabel = fix(c.noteLabel, flag);
  const trunk = fix(c.trunk, flag);
  const cards = c.cards.map((x) => fixCard(x, flag));
  if (name === c.name && description === c.description && noteLabel === c.noteLabel && trunk === c.trunk && cards.every((x, i) => x === c.cards[i])) return c;
  return { ...c, name, description, noteLabel, trunk, cards };
}

function fixTrunk(t: Trunk, flag: { changed: boolean }): Trunk {
  const name = fix(t.name, flag)!;
  const description = fix(t.description, flag);
  const sets = t.sets.map((s) => {
    const n = fix(s.name, flag)!;
    return n === s.name ? s : { ...s, name: n };
  });
  if (name === t.name && description === t.description && sets.every((s, i) => s === t.sets[i])) return t;
  return { ...t, name, description, sets };
}

/** Walk a collection document and repair known Latin-1 mojibake from an earlier sync decode. */
export function repairCollectionData(data: AppData): { data: AppData; changed: boolean } {
  const flag = { changed: false };
  const collections = data.collections.map((c) => fixCollection(c, flag));
  const trunks = data.trunks.map((t) => fixTrunk(t, flag));
  const fixed = flag.changed ? { ...data, collections, trunks } : data;
  // vc57: one slot per set code in standard sets (sheet '<card> (extended art)' rows merged into the catalog row).
  const deduped = dedupeSetCollections(fixed);
  if (deduped !== fixed) return { data: deduped, changed: true };
  if (!flag.changed) return { data, changed: false };
  return { data: fixed, changed: true };
}
