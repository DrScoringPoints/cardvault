import { parseBackup } from './backup';
import { normalizeBinderSlots } from './binder-slots';
import { pruneEmptyTrunks } from './binders';
import { mergeBrowse } from './dashboard-order';
import { stripPrintings } from './printings';
import { repairCollectionData } from './mojibake';
import { mergeExtraOwned } from './extra-owned';
import { dropTypoPrefixRows, guardCollectionRows } from './catalog';
import { OWNED_FIELDS, pickOwned, type AppData, type BoxCheck, type Card, type Collection, type PriceMark, type Trunk, type WishItem, type WorthSnapshot } from './types';

export const SYNC_FILE = 'collection.json';
export const SYNC_MESSAGE = 'cardvault sync';
export const TOO_LARGE_MESSAGE = 'The collection file on GitHub is larger than 1 MB and could not be read. Your local data is unchanged. Try Sync again, or export a JSON backup.';
export const CONFLICT_FINAL_MESSAGE = 'The file changed on GitHub again. Your local data is unchanged — press Sync now to try once more.';

const cardKey = (c: Card) => `${c.number}|${c.name}`.toLowerCase();
const later = (a?: string, b?: string) => (a && b ? (a >= b ? a : b) : a || b);

function colTime(c: Collection): string { return c.updatedAt || ''; }
function tickTime(c: Card): string { return c.ownedUpdatedAt || ''; }

function pickSlot(a: Card, b: Card): Pick<Card, 'page' | 'slot' | 'slotUpdatedAt'> {
  const ta = a.slotUpdatedAt || '';
  const tb = b.slotUpdatedAt || '';
  const win = ta && tb ? (tb > ta ? b : a) : tb ? b : ta ? a : (b.page != null ? b : a);
  return { page: win.page, slot: win.slot, slotUpdatedAt: win.slotUpdatedAt };
}

export function mergeCards(a: Card[], b: Card[], removed: { key: string; at: string }[] = []): Card[] {
  const rem = new Map(removed.map((r) => [r.key, r.at]));
  const map = new Map<string, Card>();
  for (const c of [...a, ...b]) {
    const k = cardKey(c);
    const prev = map.get(k);
    if (!prev) { map.set(k, { ...c }); continue; }
    const ta = tickTime(prev), tb = tickTime(c);
    // Owned tick, printing, edition, condition, qty and cost basis travel together (last ownedUpdatedAt wins).
    let win: Card = prev;
    if (ta && tb) { if (tb > ta) win = c; }
    else if (tb && !ta) win = c;
    const owned: Partial<Card> = pickOwned(win);
    if (!ta && !tb) {
      const a = pickOwned(prev) as Record<string, unknown>, b = pickOwned(c) as Record<string, unknown>;
      for (const f of OWNED_FIELDS) (owned as Record<string, unknown>)[f] = a[f] || b[f];
      owned.owned = prev.owned || c.owned;
    }
    // Unchecked cards keep their marks, add date and basis (a re-check restores them), so nothing is cleared here.
    // The add date and basis are never cleared on purpose, so a winner without them (older client) keeps the other side's.
    const lose = win === prev ? c : prev;
    owned.addedAt = owned.addedAt ?? lose.addedAt;
    owned.basis = owned.basis ?? lose.basis;
    const merged: Card = { ...prev, ...c, id: prev.id, ...owned, ...pickSlot(prev, c), owned: !!owned.owned };
    // Extra owned rarities (1.0.5.8): merged per rarity by their own time, so two devices each adding one keep both.
    const extras = mergeExtraOwned(prev.extraOwned, c.extraOwned);
    if (extras) merged.extraOwned = extras; else delete merged.extraOwned;
    map.set(k, merged);
  }
  return [...map.values()].filter((c) => {
    const at = rem.get(cardKey(c));
    if (!at) return true;
    const t = tickTime(c);
    return t > at; // a later tick resurrects the card
  });
}

function mergeRemoved(a: { key: string; at: string }[] = [], b: { key: string; at: string }[] = []) {
  const m = new Map<string, string>();
  for (const r of [...a, ...b]) {
    const prev = m.get(r.key);
    if (!prev || r.at > prev) m.set(r.key, r.at);
  }
  return [...m.entries()].map(([key, at]) => ({ key, at }));
}

export function mergeCollections(local: Collection, remote: Collection): Collection {
  const newer = colTime(remote) > colTime(local) ? remote : local;
  const older = newer === remote ? local : remote;
  const removed = mergeRemoved(local.removed, remote.removed);
  return {
    ...older,
    ...newer,
    id: local.id,
    cards: normalizeBinderSlots(mergeCards(local.cards, remote.cards, removed), newer.pages || older.pages),
    removed,
    officialCount: newer.officialCount ?? older.officialCount,
    tcgDate: newer.tcgDate ?? older.tcgDate,
    series: newer.series ?? older.series,
    setCode: newer.setCode ?? older.setCode,
    // Last write wins, including a clear (the compact sync doc always sends trunk/pages).
    trunk: newer.trunk || undefined,
    pages: newer.pages || undefined,
    reported: newer.reported ?? older.reported,
    origin: newer.origin ?? older.origin,
  };
}

function mergeTrunks(a: Trunk[], b: Trunk[]): Trunk[] {
  const map = new Map<string, Trunk>();
  for (const t of [...a, ...b]) {
    const k = t.name.toLowerCase();
    const prev = map.get(k);
    if (!prev) { map.set(k, { ...t, sets: [...t.sets] }); continue; }
    const sets = [...prev.sets];
    for (const s of t.sets) {
      if (!sets.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) sets.push(s);
    }
    map.set(k, { ...prev, description: prev.description || t.description, sets });
  }
  return [...map.values()];
}

function mergeTrashed(a: { id: string; at: string }[] = [], b: { id: string; at: string }[] = []) {
  const m = new Map<string, string>();
  for (const r of [...a, ...b]) {
    const prev = m.get(r.id);
    if (!prev || r.at > prev) m.set(r.id, r.at);
  }
  return [...m.entries()].map(([id, at]) => ({ id, at }));
}

/** Merge two CardVault documents. Last-write-wins per card tick (ownedUpdatedAt); collections merged by id. */
export function mergeAppData(local: AppData, remote: AppData): AppData {
  const trashed = mergeTrashed(local.trashed, remote.trashed);
  const trashAt = new Map(trashed.map((t) => [t.id, t.at]));
  const ids = new Set([...local.collections, ...remote.collections].map((c) => c.id));
  const collections: Collection[] = [];
  for (const id of ids) {
    const l = local.collections.find((c) => c.id === id);
    const remoteCol = remote.collections.find((c) => c.id === id);
    // Remote side guard: a copy written by 1.0.5.4 vc18 can still hold YGOPRODeck typo rows (GTP2 in GFP2).
    const r = remoteCol ? dropTypoPrefixRows(remoteCol) : undefined;
    const merged = l && r ? mergeCollections(l, r) : (l || r)!;
    const dead = trashAt.get(id);
    if (dead && (colTime(merged) <= dead || !colTime(merged))) continue;
    collections.push(merged);
  }
  return {
    version: 1,
    collections,
    trunks: pruneEmptyTrunks(mergeTrunks(local.trunks, remote.trunks), collections),
    updatedAt: later(local.updatedAt, remote.updatedAt) || new Date().toISOString(),
    trashed,
    ...(() => { const codes = [...new Set([...(local.azOnlySetCodes ?? []), ...(remote.azOnlySetCodes ?? [])].map((c) => c.trim().toUpperCase()).filter(Boolean))]; return codes.length ? { azOnlySetCodes: codes } : {}; })(),
    lastExportAt: later(local.lastExportAt, remote.lastExportAt),
    ...(() => { const m = [local.azOnlyMigratedAt, remote.azOnlyMigratedAt].filter((x): x is string => !!x).sort()[0]; return m ? { azOnlyMigratedAt: m } : {}; })(),
    ...(() => { const m = [local.azRetailSeededAt, remote.azRetailSeededAt].filter((x): x is string => !!x).sort()[0]; return m ? { azRetailSeededAt: m } : {}; })(),
    ...(local.gainsSince || remote.gainsSince ? { gainsSince: [local.gainsSince, remote.gainsSince].filter(Boolean).sort()[0] } : {}),
    ...optional('snapshots', mergeSnapshots(local.snapshots, remote.snapshots)),
    ...optional('priceMarks', mergeMarks(local.priceMarks, remote.priceMarks)),
    ...optional('wishlist', mergeById(local.wishlist, remote.wishlist)),
    ...optional('boxChecks', mergeById(local.boxChecks, remote.boxChecks)),
    ...(mergeBrowse(local.browse, remote.browse, (local.updatedAt || '') >= (remote.updatedAt || '')) ? { browse: mergeBrowse(local.browse, remote.browse, (local.updatedAt || '') >= (remote.updatedAt || '')) } : {}),
  };
}

function optional<K extends string, T>(key: K, list: T[]): Partial<Record<K, T[]>> {
  return list.length ? ({ [key]: list } as Record<K, T[]>) : {};
}

/** One snapshot per day; the one recorded later in that day wins. */
export function mergeSnapshots(a: WorthSnapshot[] = [], b: WorthSnapshot[] = []): WorthSnapshot[] {
  const m = new Map<string, WorthSnapshot>();
  for (const s of [...a, ...b]) { const p = m.get(s.date); if (!p || s.at > p.at) m.set(s.date, s); }
  return [...m.values()].sort((x, y) => x.date.localeCompare(y.date));
}

export const MAX_PRICE_MARKS = 3;
export function mergeMarks(a: PriceMark[] = [], b: PriceMark[] = []): PriceMark[] {
  const m = new Map<string, PriceMark>();
  for (const s of [...a, ...b]) { const p = m.get(s.date); m.set(s.date, p ? { date: s.date, prices: { ...p.prices, ...s.prices } } : s); }
  return [...m.values()].sort((x, y) => x.date.localeCompare(y.date)).slice(-MAX_PRICE_MARKS);
}

/** Wishlist rows: last updatedAt wins; deleted rows are tombstones so a delete syncs. */
export function mergeById<T extends WishItem | BoxCheck>(a: T[] = [], b: T[] = []): T[] {
  const m = new Map<string, T>();
  for (const r of [...a, ...b]) { const p = m.get(r.id); if (!p || r.updatedAt > p.updatedAt) m.set(r.id, r); }
  return [...m.values()];
}

function isRebuildableCatalog(c: Collection): boolean {
  return c.origin === 'catalog' || (c.source === 'YGOPRODeck' && c.kind === 'set');
}

/** Drop catalog card lists that can be rebuilt from the API; keep ticks and imported/custom cards. */
export function compactForSync(data: AppData): AppData {
  const slim = stripPrintings(data);
  return {
    ...slim,
    trunks: pruneEmptyTrunks(slim.trunks, slim.collections),
    collections: slim.collections.map((c) => {
      if (!isRebuildableCatalog(c)) return c;
      const cards = c.cards.filter((x) => x.owned || x.ownedUpdatedAt);
      const incomplete = cards.length < c.cards.length || (typeof c.officialCount === 'number' && cards.length < c.officialCount);
      return { ...c, cards, cardsLoaded: incomplete ? false : c.cardsLoaded };
    }),
  };
}

/** Stable comparison of sync-worthy fields, ignoring document updatedAt. */
export function syncFingerprint(data: AppData): string {
  const d = compactForSync(data);
  const collections = [...d.collections].map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
    source: c.source,
    description: c.description ?? null,
    setCode: c.setCode ?? null,
    trunk: c.trunk ?? null,
    pages: c.pages ?? null,
    origin: c.origin ?? null,
    series: c.series ?? null,
    tcgDate: c.tcgDate ?? null,
    officialCount: c.officialCount ?? null,
    removed: c.removed ?? [],
    cards: [...c.cards].map((x) => ({
      number: x.number,
      name: x.name,
      rarity: x.rarity,
      price: x.price,
      owned: x.owned,
      ownedUpdatedAt: x.ownedUpdatedAt ?? null,
      ownedPrinting: x.ownedPrinting ?? null,
      ownedEdition: x.ownedEdition ?? null,
      condition: x.condition ?? null,
      qty: x.qty ?? null,
      basis: x.basis ?? null,
      paid: x.paid ?? null,
      addedAt: x.addedAt ?? null,
      ...(x.extraOwned?.length ? { extraOwned: [...x.extraOwned].sort((p, q) => p.ownedPrinting.localeCompare(q.ownedPrinting)) } : {}),
      set: x.set ?? null,
      group: x.group ?? null,
      note: x.note ?? null,
      page: x.page ?? null,
      slot: x.slot ?? null,
      slotUpdatedAt: x.slotUpdatedAt ?? null,
    })).sort((a, b) => `${a.number}|${a.name}`.localeCompare(`${b.number}|${b.name}`)),
  })).sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({ version: d.version, collections, trunks: d.trunks, trashed: d.trashed ?? [], azOnlySetCodes: [...new Set(['MAMO', ...(d.azOnlySetCodes ?? [])])].sort(), gainsSince: d.gainsSince ?? null, snapshots: d.snapshots ?? [], priceMarks: d.priceMarks ?? [], wishlist: d.wishlist ?? [], boxChecks: d.boxChecks ?? [], browse: d.browse ?? null });
}

export function sameSyncContent(a: AppData, b: AppData): boolean {
  return syncFingerprint(a) === syncFingerprint(b);
}

/** True when a catalog collection still carries a full card list that can be rebuilt from the API. */
export function hasRebuildableCardLists(data: AppData): boolean {
  return data.collections.some((c) => {
    if (!isRebuildableCatalog(c)) return false;
    const kept = c.cards.filter((x) => x.owned || x.ownedUpdatedAt);
    return kept.length < c.cards.length;
  });
}

export interface GitHubContentsMeta { sha?: string; content?: string; message?: string; status: number }

export interface GitHubClientOptions {
  owner: string;
  repo: string;
  token: string;
  fetch?: typeof fetch;
}

export function parseOwnerRepo(input: string): { owner: string; repo: string } {
  const s = input.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/, '').replace(/^\/+/, '');
  const [owner, repo] = s.split('/').map((x) => x.trim());
  if (!owner || !repo || s.split('/').length !== 2) throw new Error('Repo should look like owner/repo, for example DrScoringPoints/cardvault-data.');
  return { owner, repo };
}

function ghHeaders(token: string, accept = 'application/vnd.github+json'): Headers {
  return new Headers({
    Accept: accept,
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  });
}

function redact(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  return new Error(msg.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').replace(/ghp_[A-Za-z0-9]+/g, '[redacted]').replace(/github_pat_[A-Za-z0-9_]+/g, '[redacted]'));
}

export function isTooLargePayload(status: number, json: Record<string, unknown> = {}, text = ''): boolean {
  if (status !== 403) return false;
  const blob = `${json.message ?? ''} ${json.code ?? ''} ${text}`;
  return /too[_\s-]?large|blob is too large|larger than 1\s*MB/i.test(blob);
}

export function explainGithubStatus(status: number, repo: string, fileMissing = false): string {
  if (status === 401) return 'GitHub rejected the token. Check that it is a fine-grained personal access token and still valid.';
  if (status === 403) return 'GitHub denied access. The token needs Contents read and write on that one repository.';
  if (status === 404) return fileMissing ? `The file ${SYNC_FILE} is not in ${repo} yet and will be created on the first successful sync.` : `Repository ${repo} was not found, or this token cannot see it. Check the owner/repo name and that the token is allowed to access that private repo.`;
  if (status === 409) return 'The file changed on GitHub while we were syncing. Retrying…';
  return `GitHub returned ${status}.`;
}

async function gh(opts: GitHubClientOptions, method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const f = opts.fetch ?? fetch;
  try {
    const res = await f(`https://api.github.com${path}`, {
      method,
      headers: ghHeaders(opts.token),
      body: body == null ? undefined : JSON.stringify(body),
    });
    let json: Record<string, unknown> = {};
    try { json = await res.json() as Record<string, unknown>; } catch { /* empty or not json */ }
    return { status: res.status, json };
  } catch (e) { throw redact(e); }
}

async function ghText(opts: GitHubClientOptions, path: string, accept: string): Promise<{ status: number; text: string }> {
  const f = opts.fetch ?? fetch;
  try {
    const res = await f(`https://api.github.com${path}`, { method: 'GET', headers: ghHeaders(opts.token, accept) });
    const text = res.status === 200 ? decodeUtf8Bytes(await res.arrayBuffer()) : await res.text();
    return { status: res.status, text };
  } catch (e) { throw redact(e); }
}

/** Decode base64 as UTF-8. Plain atob() is Latin-1 and garbles ·, –, and emoji. */
export function decodeBase64(content: string): string {
  const clean = content.replace(/\s+/g, '');
  const bin = typeof atob === 'function' ? atob(clean) : Buffer.from(clean, 'base64').toString('binary');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) & 0xff;
  return new TextDecoder('utf-8').decode(bytes);
}

export function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function decodeUtf8Bytes(buf: ArrayBuffer): string {
  return new TextDecoder('utf-8').decode(buf);
}

/**
 * GitHub's own JSON for a file (contents/blob metadata), not the file. For files over 1 MB the contents API
 * answers 200 with this envelope and an empty `content` (encoding "none"), even when the raw media type was asked for.
 */
export function isGithubFileEnvelope(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  if (Array.isArray(o.collections) || 'version' in o) return false;
  return typeof o.sha === 'string' && typeof o.encoding === 'string' && ('content' in o || '_links' in o || 'download_url' in o || 'git_url' in o);
}

type TextResult = { kind: 'ok'; data: AppData } | { kind: 'envelope' } | { kind: 'invalid'; error: Error };

/** Parse downloaded text as a CardVault document; report GitHub metadata envelopes separately so the next source is tried. */
function readCollectionText(text: string): TextResult {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { kind: 'invalid', error: new Error('The collection.json on GitHub is not valid JSON.') }; }
  if (isGithubFileEnvelope(raw)) {
    const o = raw as Record<string, unknown>;
    const content = typeof o.content === 'string' ? o.content.replace(/\s+/g, '') : '';
    if (o.encoding === 'base64' && content) {
      try { raw = JSON.parse(decodeBase64(content)); } catch { return { kind: 'invalid', error: new Error('The collection.json on GitHub is not valid JSON.') }; }
      if (isGithubFileEnvelope(raw)) return { kind: 'envelope' };
    } else {
      return { kind: 'envelope' };
    }
  }
  try {
    const { data } = repairCollectionData(parseBackup(raw));
    return { kind: 'ok', data };
  } catch (e) {
    return { kind: 'invalid', error: e instanceof Error ? e : new Error(String(e)) };
  }
}

function parseCollectionText(text: string): AppData {
  const r = readCollectionText(text);
  if (r.kind === 'ok') return r.data;
  if (r.kind === 'envelope') throw new Error(TOO_LARGE_MESSAGE);
  throw r.error;
}

async function shaForSyncFile(opts: GitHubClientOptions): Promise<string | undefined> {
  const { owner, repo } = opts;
  const f = opts.fetch ?? fetch;
  try {
    const res = await f(`https://api.github.com/repos/${owner}/${repo}/contents/`, { method: 'GET', headers: ghHeaders(opts.token) });
    if (res.ok) {
      const list: unknown = await res.json();
      if (Array.isArray(list)) {
        const hit = list.find((x) => x && typeof x === 'object' && (x as { name?: string }).name === SYNC_FILE) as { sha?: string } | undefined;
        if (hit?.sha) return String(hit.sha);
      }
    }
  } catch { /* try the tree next */ }
  const tree = await gh(opts, 'GET', `/repos/${owner}/${repo}/git/trees/HEAD`);
  const entries = (tree.json as { tree?: { path?: string; sha?: string }[] }).tree ?? [];
  return entries.find((e) => e.path === SYNC_FILE)?.sha;
}

/**
 * Read a sync file the contents API would not inline (over 1 MB). Tries, in order:
 * 1. the Git Data blob API with the raw media type (serves blobs up to 100 MB, no envelope),
 * 2. the contents API with the raw media type,
 * 3. the blob API's base64 JSON,
 * 4. download_url (raw.githubusercontent.com refuses the CORS preflight that the Authorization header triggers,
 *    so a failure here just moves on).
 * A response that is GitHub's metadata envelope is never parsed as the collection; the next source is tried.
 */
async function pullLargeFile(opts: GitHubClientOptions, sha?: string, downloadUrl?: string): Promise<{ data: AppData; sha?: string; rawLength?: number } | null> {
  const { owner, repo } = opts;
  let invalid: Error | null = null;
  const accept = (text: string, useSha?: string): { data: AppData; sha?: string; rawLength?: number } | null => {
    const r = readCollectionText(text);
    if (r.kind === 'ok') return { data: r.data, sha: useSha, rawLength: text.length };
    if (r.kind === 'invalid') invalid = r.error;
    return null;
  };

  const useSha = sha || await shaForSyncFile(opts);
  if (useSha) {
    const rawBlob = await ghText(opts, `/repos/${owner}/${repo}/git/blobs/${useSha}`, 'application/vnd.github.raw');
    if (rawBlob.status === 200 && rawBlob.text) {
      const got = accept(rawBlob.text, useSha);
      if (got) return got;
    }
  }

  const raw = await ghText(opts, `/repos/${owner}/${repo}/contents/${SYNC_FILE}`, 'application/vnd.github.raw');
  if (raw.status === 200 && raw.text) {
    const got = accept(raw.text, useSha);
    if (got) return got;
  }

  if (useSha) {
    const blob = await gh(opts, 'GET', `/repos/${owner}/${repo}/git/blobs/${useSha}`);
    if (blob.status < 400) {
      const content = String(blob.json.content ?? '');
      const encoding = String(blob.json.encoding ?? 'base64');
      const text = encoding === 'base64' ? decodeBase64(content) : content;
      if (text) {
        const got = accept(text, useSha);
        if (got) return got;
      }
    }
  }

  if (downloadUrl) {
    const f = opts.fetch ?? fetch;
    for (const headers of [undefined, ghHeaders(opts.token)]) {
      try {
        const res = await f(downloadUrl, headers ? { method: 'GET', headers } : { method: 'GET' });
        if (res.ok) {
          const text = decodeUtf8Bytes(await res.arrayBuffer());
          const got = accept(text, useSha);
          if (got) return got;
        }
      } catch { /* CORS or network: try the next form */ }
    }
  }

  if (invalid) throw invalid;
  return null;
}

export async function pullCollection(opts: GitHubClientOptions): Promise<{ data: AppData | null; sha?: string; fileMissing: boolean; rawLength?: number }> {
  const { owner, repo } = opts;
  const probe = await gh(opts, 'GET', `/repos/${owner}/${repo}`);
  if (probe.status === 401 || probe.status === 403) throw new Error(explainGithubStatus(probe.status, `${owner}/${repo}`));
  if (probe.status === 404) throw new Error(explainGithubStatus(404, `${owner}/${repo}`, false));
  if (probe.status >= 400) throw new Error(explainGithubStatus(probe.status, `${owner}/${repo}`));

  const file = await gh(opts, 'GET', `/repos/${owner}/${repo}/contents/${SYNC_FILE}`);
  if (file.status === 404) return { data: null, fileMissing: true };

  const sha = typeof file.json.sha === 'string' ? file.json.sha : undefined;
  const content = typeof file.json.content === 'string' ? String(file.json.content).replace(/\s+/g, '') : '';
  const downloadUrl = typeof file.json.download_url === 'string' ? file.json.download_url : undefined;
  const tooLarge = isTooLargePayload(file.status, file.json);

  if (file.status === 200 && content) {
    const text = decodeBase64(content);
    return { data: parseCollectionText(text), sha: sha ?? '', fileMissing: false, rawLength: text.length };
  }

  if (file.status === 200 || tooLarge) {
    const got = await pullLargeFile(opts, sha, downloadUrl);
    if (got) return { data: got.data, sha: got.sha ?? sha ?? '', fileMissing: false, rawLength: got.rawLength };
    throw new Error(TOO_LARGE_MESSAGE);
  }

  if (file.status >= 400) throw new Error(explainGithubStatus(file.status, `${owner}/${repo}`));
  throw new Error(TOO_LARGE_MESSAGE);
}

export async function pushCollection(opts: GitHubClientOptions, data: AppData, sha?: string): Promise<{ sha: string }> {
  const { owner, repo } = opts;
  const json = JSON.stringify(data);
  const encoded = encodeUtf8Base64(json);
  const body: Record<string, unknown> = { message: SYNC_MESSAGE, content: encoded };
  if (sha) body.sha = sha;
  const res = await gh(opts, 'PUT', `/repos/${owner}/${repo}/contents/${SYNC_FILE}`, body);
  if (res.status === 409 || res.status === 422) {
    const err = new Error(explainGithubStatus(409, `${owner}/${repo}`));
    (err as Error & { conflict: true }).conflict = true;
    throw err;
  }
  if (res.status >= 400) throw new Error(explainGithubStatus(res.status, `${owner}/${repo}`));
  const newSha = (res.json.content as { sha?: string } | undefined)?.sha ?? '';
  return { sha: newSha };
}

export type SyncResult = { data: AppData; created: boolean; pushed: boolean };

/** Pull, merge with the latest local data, push only when the merged file differs. Retries once on a sha conflict. */
export async function syncWithGithub(localOrGet: AppData | (() => AppData), opts: GitHubClientOptions): Promise<SyncResult> {
  const getLocal = typeof localOrGet === 'function' ? localOrGet : () => localOrGet;

  const once = async (pre?: { data: AppData | null; sha?: string; fileMissing: boolean; rawLength?: number }): Promise<SyncResult> => {
    const pulled = pre ?? await pullCollection(opts);
    const local = getLocal();
    const merged = pulled.data ? guardCollectionRows(mergeAppData(local, pulled.data)) : local;
    const outgoing = compactForSync(merged);
    if (pulled.data && sameSyncContent(outgoing, pulled.data) && !hasRebuildableCardLists(pulled.data)) {
      const outgoingLen = JSON.stringify(outgoing).length;
      const remoteLen = pulled.rawLength ?? JSON.stringify(pulled.data).length;
      if (outgoingLen >= remoteLen) return { data: merged, created: false, pushed: false };
    }
    await pushCollection(opts, outgoing, pulled.sha);
    return { data: merged, created: pulled.fileMissing, pushed: true };
  };

  try {
    return await once();
  } catch (e) {
    if (!(e as { conflict?: boolean }).conflict) throw redact(e);
    try {
      const pulled = await pullCollection(opts);
      return await once(pulled);
    } catch (e2) {
      if ((e2 as { conflict?: boolean }).conflict) throw new Error(CONFLICT_FINAL_MESSAGE);
      throw redact(e2);
    }
  }
}
