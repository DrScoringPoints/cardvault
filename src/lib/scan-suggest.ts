import { foldName } from './name-search';
import { scanNameLines } from './scan-name';

/**
 * vc40 predictive scan suggestions (Devin 4:20 PM CT: "id rather it just be predictive on some potential options").
 * When a scan read doesn't match exactly, rank known set codes / card names by closeness and offer up to 5.
 * Suggestions are only ever shown; nothing is added until the user taps one.
 */
export const MAX_SUGGESTIONS = 5;

/** Character pairs the camera often confuses. */
const CONFUSE: Record<string, string> = {
  O: '0DQ', '0': 'ODQ', D: '0O', Q: '0O',
  I: '1L|', '1': 'IL|', L: '1I|', '|': '1IL',
  S: '5', '5': 'S',
  B: '8', '8': 'B',
  Z: '2', '2': 'Z',
  G: '6', '6': 'G',
  T: '7', '7': 'T',
};
function confusable(a: string, b: string): boolean {
  return (CONFUSE[a] ?? '').includes(b);
}

/** Edit distance where a confusable substitution costs 0.4 and a missing/extra dash costs 0.2. */
export function ocrDistance(a: string, b: string): number {
  const n = a.length, m = b.length;
  const d: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const delCost = (c: string) => (c === '-' ? 0.2 : 1);
  for (let i = 1; i <= n; i++) d[i][0] = d[i - 1][0] + delCost(a[i - 1]);
  for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + delCost(b[j - 1]);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const ca = a[i - 1], cb = b[j - 1];
      const sub = ca === cb ? 0 : confusable(ca, cb) ? 0.4 : 1;
      d[i][j] = Math.min(d[i - 1][j - 1] + sub, d[i - 1][j] + delCost(ca), d[i][j - 1] + delCost(cb));
    }
  }
  return d[n][m];
}

export interface CodeSuggestion {
  code: string;
  name: string | null;
  score: number;
}

const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9-]/g, '');

/**
 * Closest known set codes to a read that matched nothing.
 * read: the parsed code (e.g. "LOB-ENO01") or the raw read line.
 * known: every known printing code (price snapshot + collection rows).
 * nameOf: optional card name for a code, shown with the option.
 */
export function suggestSetCodes(
  read: string,
  known: Iterable<string>,
  nameOf?: (code: string) => string | null,
  limit = MAX_SUGGESTIONS,
): CodeSuggestion[] {
  const q = cleanCode(read);
  if (q.replace(/-/g, '').length < 4) return [];
  const qNoDash = q.replace(/-/g, '');
  const out: CodeSuggestion[] = [];
  const seen = new Set<string>();
  for (const raw of known) {
    const code = raw.toUpperCase();
    if (seen.has(code)) continue;
    seen.add(code);
    const dist = Math.min(ocrDistance(q, code), ocrDistance(qNoDash, code.replace(/-/g, '')) + 0.2);
    const len = Math.max(q.length, code.length, 1);
    const score = 1 - dist / len;
    // Reasonably close: at most about a quarter of the code differs (OCR confusions count as small).
    if (dist <= Math.max(1.6, len * 0.28)) out.push({ code, name: nameOf?.(code) ?? null, score });
  }
  out.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  return out.slice(0, limit);
}

/** Pull a code-looking token out of the raw read when the strict parser found nothing (e.g. "L0B ENOO1"). */
export function looseCodeFromText(text: string): string | null {
  const up = text.toUpperCase().replace(/[–—‐\u00B7\u2022]/g, '-');
  const m = /(?:^|[^A-Z0-9])([A-Z0-9]{2,5})\s*-?\s*([A-Z]{0,2})\s*([0-9OILSBZG|]{2,4})(?![A-Z0-9])/.exec(up);
  if (!m) return null;
  if (!/[0-9]/.test(m[3])) return null;
  return m[1] + '-' + m[2] + m[3];
}

export interface NameSuggestion {
  name: string;
  score: number;
}

function lev(a: string, b: string): number {
  const n = a.length, m = b.length;
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[m];
}

/** Similarity 0..1 of a read line to a card name, allowing misreads, partial reads and OCR confusions. */
export function nameSimilarity(read: string, name: string): number {
  const r = foldName(read), n = foldName(name);
  if (!r || !n) return 0;
  const norm = (s: string) => s.replace(/O/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
  let full = 1 - lev(r, n) / Math.max(r.length, n.length);
  full = Math.max(full, 1 - lev(norm(r), norm(n)) / Math.max(r.length, n.length));
  // Partial read: the read is a chunk of the name (or the name is a chunk of the read plus noise).
  let partial = 0;
  if (r.length >= 4 && n.length > r.length) {
    let best = Infinity;
    for (let i = 0; i + r.length <= n.length + 1 && i < n.length; i++) {
      const piece = n.slice(i, i + r.length);
      best = Math.min(best, lev(r, piece));
    }
    partial = (1 - best / r.length) * 0.92;
  } else if (n.length >= 4 && r.length > n.length) {
    let best = Infinity;
    for (let i = 0; i + n.length <= r.length; i++) best = Math.min(best, lev(n, r.slice(i, i + n.length)));
    partial = (1 - best / n.length) * 0.9;
  }
  // Word-level closeness: each read word is matched to a name word (a cut-off word like "b" for "black" counts
  // as a prefix), and leftover name words lower the score, so a lone word like "MONSTER" doesn't tie full reads.
  const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const rws = words(read), nws = words(name);
  let wordScore = 0;
  if (rws.length && nws.length) {
    const used = new Set<number>();
    let sum = 0;
    for (const w of rws) {
      let best = 0, bi = -1;
      nws.forEach((v, j) => {
        if (used.has(j)) return;
        let sc = 1 - lev(w, v) / Math.max(w.length, v.length);
        if (w.length < v.length && w.length >= 1 && v.startsWith(w)) sc = Math.max(sc, 0.85);
        if (sc > best) { best = sc; bi = j; }
      });
      if (bi >= 0 && best >= 0.5) used.add(bi);
      sum += best >= 0.5 ? best : 0;
    }
    wordScore = sum / Math.max(rws.length, nws.length);
  }
  const fullName = Math.max(full, wordScore);
  // A partial read of a longer name ranks below a close whole-name match.
  const cover = Math.min(1, r.length / Math.max(1, n.length));
  const partialAdj = partial * (0.7 + 0.3 * cover);
  // Word overlap helps reads that drop a word.
  const rw = new Set(rws.filter((w) => w.length >= 3));
  const nw = nws.filter((w) => w.length >= 3);
  const overlap = nw.length && rw.size ? nw.filter((w) => rw.has(w)).length / Math.max(nw.length, rw.size) : 0;
  return Math.max(fullName, partialAdj, overlap * 0.85);
}

/**
 * Closest card names to an imperfect read. Uses the top lines of the read (the name sits at the top of a card).
 * Returns [] when nothing is reasonably close.
 */
export function suggestCardNames(text: string, names: readonly string[], limit = MAX_SUGGESTIONS): NameSuggestion[] {
  let lines = scanNameLines(text);
  if (!lines.length) {
    lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => (l.match(/[A-Za-z]/g) ?? []).length >= 3).slice(0, 3);
  }
  if (!lines.length || !names.length) return [];
  const queries = [...lines];
  for (let i = 0; i + 1 < lines.length; i++) queries.push(lines[i] + ' ' + lines[i + 1]);
  const scored: NameSuggestion[] = [];
  for (const name of names) {
    let best = 0;
    for (const q of queries) best = Math.max(best, nameSimilarity(q, name));
    if (best >= 0.6) scored.push({ name, score: best });
  }
  scored.sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
  // Drop weak tail options far behind the best one.
  const top = scored[0]?.score ?? 0;
  return scored.filter((s) => s.score >= top - 0.2).slice(0, limit);
}

/**
 * Other writings of the same set code: older sets are stored without the "EN" region (LOB-001) while the price
 * list also has the 25th-anniversary style (LOB-EN001). Used so a picked suggestion opens the real printing.
 */
export function codeAliases(code: string): string[] {
  const c = code.toUpperCase();
  const out = [c];
  const m = /^([A-Z0-9]{2,5})-EN([0-9A-Z]+)$/.exec(c);
  if (m) out.push(m[1] + '-' + m[2]);
  const m2 = /^([A-Z0-9]{2,5})-([0-9]{3}[A-Z]?)$/.exec(c);
  if (m2) out.push(m2[1] + '-EN' + m2[2]);
  return out;
}

/**
 * Show one option per printing: LOB-EN001 and LOB-001 are the same card number written two ways.
 * Uses the form without "EN" when that form is the one his collections / the app use (preferred), otherwise keeps the first seen.
 */
export function dedupeCodeAliases<T extends { code: string }>(list: T[], known: ReadonlySet<string>, preferred: (code: string) => boolean): T[] {
  const byKey = new Map<string, T>();
  const order: string[] = [];
  for (const item of list) {
    const key = item.code.replace(/^([A-Z0-9]{2,5})-EN([0-9])/, '$1-$2');
    let item2 = item;
    if (key !== item.code && known.has(key) && preferred(key)) item2 = { ...item, code: key };
    const cur = byKey.get(key);
    if (!cur) { byKey.set(key, item2); order.push(key); continue; }
    if (!preferred(cur.code) && preferred(item2.code)) byKey.set(key, item2);
  }
  return order.map((k) => byKey.get(k)!);
}

/** A set-code-looking string such as LOB-001, LOB-EN001 or BLMM-EN001 (a card name scan passes the name instead). */
export const looksLikeSetCode = (s: string): boolean => /^[A-Z0-9]{2,6}-[A-Z]{0,2}[0-9]{1,4}[A-Z]?$/i.test(s.trim());
