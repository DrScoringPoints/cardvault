/**
 * One name matcher for every card-name search: add-to-binder, the Search page,
 * collection / wishlist / need-list filters, and Box Check pulls.
 *
 * YGOPRODeck's fname parameter is hyphen-sensitive ("five headed dragon" is a
 * miss for Five-Headed Dragon), and a token like "five-headed" also missed when
 * the name was split on punctuation. Folding both sides the same way treats
 * hyphens, spaces and other punctuation as equal and ignored, case-insensitively:
 * "five-headed dragon", "five headed dragon" and "fiveheaded" all match.
 */

/** Lowercase and drop punctuation, spaces and hyphens: "Five-Headed Dragon" and "fiveheaded" compare equal. */
const OFFICIAL_ALIAS: Record<string, string> = {
  regulusarrow: 'arrowofregulus',
  thornfangsofvioletpoison: 'thornsofvioletpoison',
  blackjacktheshadowarmoredknight: 'shadowreaverknight21',
  earlypalmgetsthewin: 'firststrikeradvantage',
  stellarnovabonds: 'stellarnovabinding',
  elshaddollmeshahrail: 'elshaddollmeshachrer',
  reeshaddollwendikurhu: 'reeshaddollwendikuruhu',
  exstellarknightconstellarptolemyω7: 'exstellarknightconstellarptolemyomega7',
};

export function foldName(s: string): string {
  const folded = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ω]+/g, '');
  return OFFICIAL_ALIAS[folded] ?? folded;
}

/** Folded haystack contains the folded token (hyphens, spaces and punctuation ignored). */
export function foldedContains(hay: string, token: string): boolean {
  const t = foldName(token);
  return t.length > 0 && foldName(hay).includes(t);
}

/**
 * Every whitespace-separated query word must appear in the folded haystack.
 * "fiveheaded lob" still hits a Five-Headed Dragon row that lists LOB.
 */
export function tokensMatchHay(hay: string, query: string): boolean {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const h = foldName(hay);
  return tokens.every((t) => {
    const f = foldName(t);
    return f.length > 0 && h.includes(f);
  });
}

/** The folded query is a substring of the folded name. Empty / punctuation-only queries do not match. */
export function nameMatchesQuery(name: string, query: string): boolean {
  const q = foldName(query);
  return q.length >= 2 && foldName(name).includes(q);
}

/** Names that match `query`, closest first (exact fold, then prefix, then shorter names). */
export function rankNameHits(names: readonly string[], query: string): string[] {
  const q = foldName(query);
  if (q.length < 2) return [];
  const hits: Array<{ name: string; rank: number }> = [];
  for (const name of names) {
    const n = foldName(name);
    if (!n.includes(q)) continue;
    hits.push({ name, rank: n === q ? 0 : n.startsWith(q) ? 1 : 2 });
  }
  hits.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.name.localeCompare(b.name));
  return hits.map((h) => h.name);
}

/**
 * fname fallbacks when the name list is unavailable: try every mix of spaces and
 * hyphens at the word gaps ("five headed dragon" also tries "five-headed dragon").
 */
export function fnameQueryVariants(query: string): string[] {
  const q = query.trim().replace(/\s+/g, ' ');
  if (!q) return [];
  const out: string[] = [];
  const add = (s: string) => {
    const t = s.replace(/\s+/g, ' ').trim();
    if (t && !out.includes(t)) out.push(t);
  };
  add(q);
  const parts = q.split(/[\s-]+/).filter(Boolean);
  if (parts.length >= 2 && parts.length <= 6) {
    const gaps = parts.length - 1;
    for (let mask = 0; mask < (1 << gaps); mask++) {
      let s = parts[0];
      for (let i = 0; i < gaps; i++) s += ((mask >> i) & 1 ? '-' : ' ') + parts[i + 1];
      add(s);
    }
  }
  return out;
}
