import { foldName, rankNameHits } from './name-search';

/**
 * Card-name scanning. The camera sends the text lines it read (top of the card first) when no set code was in view.
 * A name alone never picks a printing: it only finds which card it is, the same way typing the name in Search does.
 */
export type NameScan =
  | { kind: 'one'; name: string }
  | { kind: 'several'; names: string[]; query: string }
  | { kind: 'none' };

/** Only the first lines count: a card's name is at the top, and effect text further down names other cards. */
export const NAME_WINDOW = 5;
export const MAX_CHOICES = 8;

const CODE_LIKE = /(?<![A-Z0-9])[A-Z0-9]{2,4}\s*[-\u2010-\u2015\u00B7\u2022_.]\s*[A-Z]{0,2}[0-9OIL|]{3}(?![A-Z0-9])/i;
const STAT_LINE = /^(ATK|DEF|LINK)\b/i;

/** The read lines worth matching: letters, not a set code, not an ATK/DEF line; duplicates dropped; top lines only. */
export function scanNameLines(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line || STAT_LINE.test(line) || CODE_LIKE.test(line)) continue;
    if ((line.match(/[A-Za-z]/g) ?? []).length < 3) continue;
    const f = foldName(line);
    if (f.length < 3 || seen.has(f)) continue;
    seen.add(f);
    out.push(line);
    if (out.length >= NAME_WINDOW) break;
  }
  return out;
}

function distinct(xs: string[]): string[] {
  return [...new Set(xs)];
}

/**
 * Match a camera read against the card-name list.
 * 1) Whole-name reads: a line (or a line joined with the next, for a long name the reader split) equals a card name
 *    once case, spaces and punctuation are ignored. A stray character or two after the name is allowed.
 * 2) Otherwise each line is matched like typing it in Search (foldName / rankNameHits). A line that finds exactly one
 *    card is a clear match; a line that finds several shows them.
 * One card opens it; several are listed instead of guessed; nothing matching says so.
 */
export function matchScannedName(text: string, names: readonly string[]): NameScan {
  const lines = scanNameLines(text);
  if (!lines.length || !names.length) return { kind: 'none' };

  const byFold = new Map<string, string[]>();
  for (const n of names) {
    const f = foldName(n);
    const list = byFold.get(f);
    if (list) list.push(n);
    else byFold.set(f, [n]);
  }
  const whole = (s: string): string[] => {
    const f = foldName(s);
    if (f.length < 3) return [];
    const hit = byFold.get(f);
    if (hit) return hit;
    for (let cut = 1; cut <= 2 && f.length - cut >= 6; cut++) {
      const h = byFold.get(f.slice(0, f.length - cut));
      if (h) return h;
    }
    return [];
  };

  const exact: string[] = [];
  let exactLine = '';
  for (let i = 0; i < lines.length; i++) {
    // A long name split over two lines ("Dark Magician" / "Girl") wins over its first half.
    const joined = i + 1 < lines.length ? whole(lines[i] + ' ' + lines[i + 1]) : [];
    const hit = joined.length ? joined : whole(lines[i]);
    if (hit.length && !exactLine) exactLine = joined.length ? lines[i] + ' ' + lines[i + 1] : lines[i];
    exact.push(...hit);
    if (joined.length) i++;
  }
  const ex = distinct(exact);
  if (ex.length === 1) return { kind: 'one', name: ex[0] };
  if (ex.length > 1) return { kind: 'several', names: ex.slice(0, MAX_CHOICES), query: exactLine };

  const single: string[] = [];
  let best: { line: string; hits: string[] } | null = null;
  for (const line of lines) {
    if (foldName(line).length < 4) continue;
    const hits = rankNameHits(names, line);
    if (!hits.length) continue;
    if (hits.length === 1) single.push(hits[0]);
    else if (!best || foldName(line).length > foldName(best.line).length) best = { line, hits };
  }
  const one = distinct(single);
  if (one.length === 1) return { kind: 'one', name: one[0] };
  if (one.length > 1) return { kind: 'several', names: one.slice(0, MAX_CHOICES), query: lines[0] };
  if (best) return { kind: 'several', names: best.hits.slice(0, MAX_CHOICES), query: best.line };
  return { kind: 'none' };
}
