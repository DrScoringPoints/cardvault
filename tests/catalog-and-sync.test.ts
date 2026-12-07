import { describe, expect, it } from 'vitest';
import { applyCatalog, classifySet, findExisting, normSetName } from '../src/lib/catalog';
import { mergeAppData, mergeCards, parseOwnerRepo, pullCollection, syncWithGithub, explainGithubStatus, SYNC_FILE, TOO_LARGE_MESSAGE, CONFLICT_FINAL_MESSAGE, decodeBase64, encodeUtf8Base64, compactForSync, hasRebuildableCardLists } from '../src/lib/sync';
import { parseBackup } from '../src/lib/backup';
import { repairCollectionData, repairMojibakeString } from '../src/lib/mojibake';
import { emptyData, type AppData, type Collection, type Card } from '../src/lib/types';

const set = (partial: { name: string; code: string; count?: number; tcgDate?: string }) =>
  ({ name: partial.name, code: partial.code, count: partial.count ?? 100, tcgDate: partial.tcgDate ?? '2026-01-01' });

describe('classifySet', () => {
  it('uses the curated list for known main and side boosters', () => {
    expect(classifySet(set({ name: 'Code of the Duelist', code: 'COTD' }))).toBe('main');
    expect(classifySet(set({ name: 'Tactical Masters', code: 'TAMA', count: 60 }))).toBe('side');
    expect(classifySet(set({ name: 'Invasion of Chaos', code: 'IOC', count: 112 }))).toBe('main');
  });
  it('excludes tins, structure decks and promos even with a 4-letter code', () => {
    expect(classifySet(set({ name: '2025 Mega-Pack Tin', code: 'MP25', count: 450 }))).toBeNull();
    expect(classifySet(set({ name: 'Structure Deck: Blue-Eyes White Destiny', code: 'SDWD', count: 43 }))).toBeNull();
    expect(classifySet(set({ name: 'OTS Tournament Pack 30', code: 'OP30', count: 27 }))).toBeNull();
  });
  it('excludes starter sets, Decks products and Mega Pack variants, plus the doubtful curated excludes', () => {
    expect(classifySet(set({ name: '2-Player Starter Set', code: 'STAS', count: 88, tcgDate: '2024-01-26' }))).toBeNull();
    expect(classifySet(set({ name: 'Legendary Hero Decks', code: 'LEHD', count: 117, tcgDate: '2018-10-04' }))).toBeNull();
    expect(classifySet(set({ name: 'Legendary Collection Kaiba Mega Pack', code: 'LCKC', count: 110, tcgDate: '2018-03-08' }))).toBeNull();
    expect(classifySet(set({ name: 'Ra Yellow Mega Pack', code: 'RYMP', count: 113, tcgDate: '2012-02-17' }))).toBeNull();
    expect(classifySet(set({ name: 'World Superstars', code: 'WSUP', count: 50, tcgDate: '2015-04-16' }))).toBeNull();
    expect(classifySet(set({ name: 'Duel Devastator', code: 'DUDE', count: 56, tcgDate: '2019-10-10' }))).toBeNull();
  });
  it('includes the curated extras that are clearly pack products', () => {
    expect(classifySet(set({ name: 'Duelist Saga', code: 'DUSA', count: 100, tcgDate: '2017-03-30' }))).toBe('main');
    expect(classifySet(set({ name: 'Premium Gold', code: 'PGLD', count: 90, tcgDate: '2014-03-28' }))).toBe('main');
    expect(classifySet(set({ name: 'War of the Giants Reinforcements', code: 'WGRT', count: 104, tcgDate: '2014-01-17' }))).toBe('main');
  });
  it('does not classify a shared set code as the curated booster when the name is a different product', () => {
    expect(classifySet(set({ name: 'Raging Battle', code: 'RGBT', count: 100, tcgDate: '2009-05-12' }))).toBe('main');
    expect(classifySet(set({ name: 'Duelist Pack Collection Tin 2009', code: 'RGBT', count: 7, tcgDate: '2009-03-10' }))).toBeNull();
    expect(classifySet(set({ name: 'Raging Battle: Special Edition', code: 'RGBT', count: 2, tcgDate: '2009-06-23' }))).toBeNull();
  });
  it('heuristically classifies unknown future core and side sets', () => {
    expect(classifySet(set({ name: 'Invented Fates', code: 'INFA', count: 101, tcgDate: '2027-04-01' }))).toBe('main');
    expect(classifySet(set({ name: 'Battles of Legend: Made Up', code: 'BLMU', count: 120, tcgDate: '2027-06-01' }))).toBe('side');
    expect(classifySet(set({ name: 'New Side Line', code: 'NSLN', count: 60, tcgDate: '2027-08-01' }))).toBeNull();
  });
});

describe('applyCatalog', () => {
  const catalog = [
    set({ name: 'Code of the Duelist', code: 'COTD', count: 100, tcgDate: '2017-08-04' }),
    set({ name: 'Tactical Masters', code: 'TAMA', count: 60, tcgDate: '2023-08-01' }),
  ];
  it('merges an imported set by name and keeps owned ticks', () => {
    const imported: Collection = {
      id: 'code-of-the-duelist', name: 'Code of the Duelist', kind: 'set', source: 'sheet', setCode: 'COTD',
      cards: [{ id: 'c:0', number: 'COTD-EN001', name: 'Cyberse Wizard', rarity: 'Super Rare', price: 0.16, owned: true }],
    };
    const data: AppData = { ...emptyData(), collections: [imported] };
    const res = applyCatalog(data, catalog, { badgeNew: false, previousCodes: [] });
    const cotd = res.data.collections.find((c) => c.id === 'code-of-the-duelist')!;
    expect(cotd.cards[0].owned).toBe(true);
    expect(cotd.series).toBe('main');
    expect(res.data.collections.filter((c) => normSetName(c.name) === 'code of the duelist')).toHaveLength(1);
    expect(res.data.collections.some((c) => c.name === 'Tactical Masters' && c.origin === 'catalog')).toBe(true);
  });
  it('does not badge every set on the first build, only later unseen codes', () => {
    const first = applyCatalog(emptyData(), catalog, { badgeNew: false, previousCodes: [] });
    expect(first.data.collections.every((c) => !c.isNew)).toBe(true);
    const later = [ ...catalog, set({ name: 'Invented Fates', code: 'INFA', count: 101, tcgDate: '2027-04-01' }) ];
    const second = applyCatalog(first.data, later, { badgeNew: true, previousCodes: ['COTD', 'NAME:code of the duelist', 'TAMA', 'NAME:tactical masters'] });
    const fresh = second.data.collections.find((c) => c.setCode === 'INFA')!;
    expect(fresh.isNew).toBe(true);
    expect(second.newlyFlagged).toBe(1);
    expect(second.data.collections.find((c) => c.setCode === 'COTD')?.isNew).toBeFalsy();
  });

  it('matches catalog sets by name, not by shared set code, and keeps the official card count', () => {
    const rgbt = [
      set({ name: 'Duelist Pack Collection Tin 2009', code: 'RGBT', count: 7, tcgDate: '2009-03-10' }),
      set({ name: 'Raging Battle Sneak Peek Participation Card', code: 'RGBT', count: 1, tcgDate: '2009-05-02' }),
      set({ name: 'Raging Battle: Special Edition', code: 'RGBT', count: 2, tcgDate: '2009-06-23' }),
      set({ name: 'Raging Battle', code: 'RGBT', count: 100, tcgDate: '2009-05-12' }),
    ];
    const res = applyCatalog(emptyData(), rgbt, { badgeNew: false, previousCodes: [] });
    const hits = res.data.collections.filter((c) => (c.setCode ?? '').toUpperCase() === 'RGBT');
    expect(hits).toHaveLength(1);
    expect(hits[0].name).toBe('Raging Battle');
    expect(hits[0].officialCount).toBe(100);
    expect(findExisting(res.data.collections, { name: 'Duelist Pack Collection Tin 2009', code: 'RGBT' })).toBeUndefined();
  });
});

const card = (p: Partial<Card> & Pick<Card, 'id' | 'name'>): Card =>
  ({ number: p.number ?? '', rarity: p.rarity ?? '', price: p.price ?? null, owned: p.owned ?? false, ...p });

describe('mergeAppData', () => {
  it('last-write-wins on owned ticks and unions collections by id', () => {
    const local: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-01T00:00:00.000Z',
      collections: [{
        id: 'a', name: 'Alpha', kind: 'set', source: 'x',
        cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: false, ownedUpdatedAt: '2026-12-01T00:00:00.000Z' })],
      }, {
        id: 'custom', name: 'My Picks', kind: 'custom', source: 'Custom', origin: 'custom',
        cards: [card({ id: 'c:0', name: 'Only Local', owned: true })],
      }],
    };
    const remote: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-02T00:00:00.000Z',
      collections: [{
        id: 'a', name: 'Alpha', kind: 'set', source: 'x',
        cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: true, ownedUpdatedAt: '2026-12-06T00:00:00.000Z' })],
      }, {
        id: 'b', name: 'Beta', kind: 'set', source: 'x', cards: [],
      }],
    };
    const m = mergeAppData(local, remote);
    expect(m.collections).toHaveLength(3);
    const a = m.collections.find((c) => c.id === 'a')!;
    expect(a.cards[0].owned).toBe(true);
    expect(m.collections.some((c) => c.id === 'custom')).toBe(true);
    expect(m.collections.some((c) => c.id === 'b')).toBe(true);
  });
  it('prefers owned=true when neither tick has a timestamp', () => {
    expect(mergeCards(
      [card({ id: '1', name: 'Foo', number: 'N', owned: true })],
      [card({ id: '1', name: 'Foo', number: 'N', owned: false })],
    )[0].owned).toBe(true);
  });
  it('honors collection trash timestamps', () => {
    const local: AppData = { version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z', collections: [], trashed: [{ id: 'gone', at: '2026-12-06T00:00:00.000Z' }] };
    const remote: AppData = { version: 1, trunks: [], updatedAt: '2026-12-01T00:00:00.000Z', collections: [{ id: 'gone', name: 'Gone', kind: 'custom', source: 'Custom', cards: [], updatedAt: '2026-12-01T00:00:00.000Z' }] };
    expect(mergeAppData(local, remote).collections).toHaveLength(0);
  });
});

describe('parseOwnerRepo', () => {
  it('accepts owner/repo and strips a github URL', () => {
    expect(parseOwnerRepo('DrScoringPoints/cardvault-data')).toEqual({ owner: 'DrScoringPoints', repo: 'cardvault-data' });
    expect(parseOwnerRepo('https://github.com/DrScoringPoints/cardvault-data')).toEqual({ owner: 'DrScoringPoints', repo: 'cardvault-data' });
    expect(() => parseOwnerRepo('just-a-name')).toThrow(/owner\/repo/);
  });
});

describe('syncWithGithub (mocked)', () => {
  const local: AppData = { version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z', collections: [{ id: 'a', name: 'Alpha', kind: 'set', source: 'x', cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: true, ownedUpdatedAt: '2026-12-06T00:00:00.000Z' })] }] };

  function encode(data: unknown) { return Buffer.from(JSON.stringify(data)).toString('base64'); }

  it('creates collection.json when the repo is empty', async () => {
    const puts: unknown[] = [];
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/repos/dev/data') && (!init || init.method === 'GET')) return new Response('{}', { status: 200 });
      if (url.includes(`/contents/${SYNC_FILE}`) && (!init || init.method === 'GET')) return new Response('{}', { status: 404 });
      if (url.includes(`/contents/${SYNC_FILE}`) && init?.method === 'PUT') {
        puts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ content: { sha: 'abc' } }), { status: 201 });
      }
      return new Response('fail', { status: 500 });
    };
    const res = await syncWithGithub(local, { owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake });
    expect(res.created).toBe(true);
    expect(puts).toHaveLength(1);
    const body = puts[0] as { content: string; sha?: string };
    expect(body.sha).toBeUndefined();
    const uploaded = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8')) as AppData;
    expect(uploaded.collections[0].cards[0].owned).toBe(true);
  });

  it('merges a remote file and retries after a 409', async () => {
    let puts = 0;
    const remote: AppData = { version: 1, trunks: [], updatedAt: '2026-12-05T00:00:00.000Z', collections: [{ id: 'b', name: 'Beta', kind: 'custom', source: 'Custom', origin: 'custom', cards: [] }] };
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/repos/dev/data') && (!init || init.method === 'GET')) return new Response('{}', { status: 200 });
      if (url.includes(`/contents/${SYNC_FILE}`) && (!init || init.method === 'GET')) {
        return new Response(JSON.stringify({ content: encode(remote), sha: 'sha1', encoding: 'base64' }), { status: 200 });
      }
      if (init?.method === 'PUT') {
        puts++;
        if (puts === 1) return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
        const body = JSON.parse(String(init.body)) as { sha?: string };
        expect(body.sha).toBe('sha1');
        return new Response(JSON.stringify({ content: { sha: 'sha2' } }), { status: 200 });
      }
      return new Response('fail', { status: 500 });
    };
    const res = await syncWithGithub(local, { owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake });
    expect(puts).toBe(2);
    expect(res.data.collections.map((c) => c.id).sort()).toEqual(['a', 'b']);
  });

  it('explains a missing repo vs a bad token without echoing the token', () => {
    expect(explainGithubStatus(404, 'x/y', false)).toMatch(/not found/i);
    expect(explainGithubStatus(401, 'x/y')).toMatch(/token/i);
    expect(explainGithubStatus(401, 'x/y')).not.toMatch(/ghp_|github_pat_/);
  });
});

describe('parseBackup v1 extras', () => {
  it('accepts a custom collection and tick timestamps', () => {
    const d = parseBackup({
      version: 1,
      collections: [{ id: 'c', name: 'Picks', kind: 'custom', source: 'Custom', origin: 'custom', cards: [{ id: 'c:0', name: 'Foo', number: 'A-001', rarity: 'Rare', price: 1, owned: true, ownedUpdatedAt: '2026-12-06T00:00:00.000Z' }] }],
    });
    expect(d.collections[0].kind).toBe('custom');
    expect(d.collections[0].cards[0].ownedUpdatedAt).toMatch(/^2026/);
  });
});

describe('pullCollection over 1 MB', () => {
  const remote: AppData = {
    version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
    collections: [{
      id: 'a', name: 'Alpha', kind: 'set', source: 'x',
      description: 'PAD'.repeat(400_000),
      cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: true, ownedUpdatedAt: '2026-12-06T00:00:00.000Z' })],
    }],
  };
  const rawBody = JSON.stringify(remote);
  it('reads a too-large contents response via the raw media type', async () => {
    const accepts: string[] = [];
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      const accept = new Headers(init?.headers).get('Accept') ?? '';
      if (url.endsWith('/repos/dev/data') && (!init || init.method === 'GET' || init.method === undefined)) {
        return new Response('{}', { status: 200 });
      }
      if (url.endsWith('/repos/dev/data/contents/') && (!init || init.method === 'GET' || init.method === undefined)) {
        return new Response(JSON.stringify([{ name: SYNC_FILE, sha: 'bigsha' }]), { status: 200 });
      }
      if (url.includes(`/contents/${SYNC_FILE}`) && (!init || init.method === 'GET' || init.method === undefined)) {
        accepts.push(accept);
        if (accept.includes('application/vnd.github.raw')) {
          expect(rawBody.length).toBeGreaterThan(1_000_000);
          return new Response(rawBody, { status: 200 });
        }
        return new Response(JSON.stringify({
          message: 'This API returns blobs up to 1 MB in size. The requested blob is too large to fetch via the Contents API.',
          status: '403',
        }), { status: 403 });
      }
      return new Response('fail', { status: 500 });
    };
    const pulled = await pullCollection({ owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake });
    expect(pulled.fileMissing).toBe(false);
    expect(pulled.sha).toBe('bigsha');
    expect(pulled.data?.collections[0].cards[0].owned).toBe(true);
    expect(accepts.some((a) => a.includes('application/vnd.github.raw'))).toBe(true);
  });
  it('uses a distinct error when a too-large file cannot be read, not denied access', async () => {
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      const accept = new Headers(init?.headers).get('Accept') ?? '';
      if (url.endsWith('/repos/dev/data') && (!init || !init.method || init.method === 'GET')) return new Response('{}', { status: 200 });
      if (url.includes(`/contents/${SYNC_FILE}`)) {
        if (accept.includes('application/vnd.github.raw')) return new Response('nope', { status: 403 });
        return new Response(JSON.stringify({ message: 'This API returns blobs up to 1 MB in size. The requested blob is too large.', code: 'too_large' }), { status: 403 });
      }
      if (url.includes('/git/trees/') || url.endsWith('/contents/')) return new Response('[]', { status: 200 });
      return new Response('fail', { status: 500 });
    };
    await expect(pullCollection({ owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake }))
      .rejects.toThrow(TOO_LARGE_MESSAGE);
    await expect(pullCollection({ owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake }))
      .rejects.not.toThrow(/denied access/i);
  });
  it('still says denied access for a plain 403', async () => {
    expect(explainGithubStatus(403, 'x/y')).toMatch(/denied access/i);
    expect(explainGithubStatus(403, 'x/y')).not.toMatch(/1 MB/i);
  });
});

describe('syncWithGithub no-op and mid-tick', () => {
  const base: AppData = {
    version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
    collections: [{
      id: 'a', name: 'Alpha', kind: 'set', source: 'x',
      cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: true, ownedUpdatedAt: '2026-12-06T00:00:00.000Z' })],
    }],
  };
  function encode(data: unknown) { return Buffer.from(JSON.stringify(data)).toString('base64'); }

  it('skips the PUT when merged content equals the remote', async () => {
    const puts: unknown[] = [];
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/repos/dev/data') && (!init || !init.method || init.method === 'GET')) return new Response('{}', { status: 200 });
      if (url.includes(`/contents/${SYNC_FILE}`) && (!init || !init.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ content: encode(base), sha: 'sha1', encoding: 'base64' }), { status: 200 });
      }
      if (init?.method === 'PUT') {
        puts.push(init.body);
        return new Response(JSON.stringify({ content: { sha: 'sha2' } }), { status: 200 });
      }
      return new Response('fail', { status: 500 });
    };
    const res = await syncWithGithub(base, { owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake });
    expect(puts).toHaveLength(0);
    expect(res.pushed).toBe(false);
    expect(res.data.updatedAt).toBe(base.updatedAt);
  });

  it('re-reads local data before merge so a tick mid-pull is not dropped', async () => {
    const remote: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-05T00:00:00.000Z',
      collections: [{
        id: 'a', name: 'Alpha', kind: 'set', source: 'x',
        cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: false, ownedUpdatedAt: '2026-12-01T00:00:00.000Z' })],
      }],
    };
    let local: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
      collections: [{
        id: 'a', name: 'Alpha', kind: 'set', source: 'x',
        cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: false, ownedUpdatedAt: '2026-12-01T00:00:00.000Z' })],
      }],
    };
    let sawFile = false;
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/repos/dev/data') && (!init || !init.method || init.method === 'GET')) return new Response('{}', { status: 200 });
      if (url.includes(`/contents/${SYNC_FILE}`) && (!init || !init.method || init.method === 'GET')) {
        sawFile = true;
        local = {
          ...local,
          collections: [{
            ...local.collections[0],
            cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: true, ownedUpdatedAt: '2026-12-06T12:00:00.000Z' })],
          }],
        };
        return new Response(JSON.stringify({ content: encode(remote), sha: 'sha1', encoding: 'base64' }), { status: 200 });
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { content: string };
        const uploaded = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8')) as AppData;
        expect(uploaded.collections[0].cards[0].owned).toBe(true);
        return new Response(JSON.stringify({ content: { sha: 'sha2' } }), { status: 200 });
      }
      return new Response('fail', { status: 500 });
    };
    const res = await syncWithGithub(() => local, { owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake });
    expect(sawFile).toBe(true);
    expect(res.pushed).toBe(true);
    expect(res.data.collections[0].cards[0].owned).toBe(true);
  });

  it('uses a final-failure message after a second 409, not Retrying', async () => {
    const remote = base;
    const local: AppData = {
      ...base,
      collections: [{
        ...base.collections[0],
        cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: false, ownedUpdatedAt: '2026-12-07T00:00:00.000Z' })],
      }],
    };
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/repos/dev/data') && (!init || !init.method || init.method === 'GET')) return new Response('{}', { status: 200 });
      if (url.includes(`/contents/${SYNC_FILE}`) && (!init || !init.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ content: encode(remote), sha: 'sha1', encoding: 'base64' }), { status: 200 });
      }
      if (init?.method === 'PUT') return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
      return new Response('fail', { status: 500 });
    };
    await expect(syncWithGithub(local, { owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake }))
      .rejects.toThrow(CONFLICT_FINAL_MESSAGE);
    await expect(syncWithGithub(local, { owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake }))
      .rejects.not.toThrow(/Retrying/i);
  });
});

describe('UTF-8 sync decode (B5)', () => {
  const note = 'DEMX-EN001  ·  Demo · $1.30';
  const title = 'Trunk Vol. 3 – Dragon';
  const mark = 'Set · promo – 🐉';
  const local: AppData = {
    version: 1, trunks: [{ name: title, sets: [{ name: title }] }], updatedAt: '2026-12-06T00:00:00.000Z',
    collections: [{
      id: 'a', name: title, kind: 'set', source: 'sheet', origin: 'import', description: note, trunk: title,
      cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', owned: true, ownedUpdatedAt: '2026-12-06T00:00:00.000Z', note: mark })],
    }],
  };

  it('decodes base64 as UTF-8, not Latin-1', () => {
    const encoded = encodeUtf8Base64(JSON.stringify({ note, title, mark }));
    const decoded = JSON.parse(decodeBase64(encoded)) as { note: string; title: string; mark: string };
    expect(decoded).toEqual({ note, title, mark });
    const latin1 = atob(encoded);
    expect(latin1).not.toBe(JSON.stringify({ note, title, mark }));
    expect(latin1).toContain('Â·');
  });

  it('round-trips ·, – and an emoji through push then pull, and the next sync skips the PUT', async () => {
    let stored: { content: string; sha: string } | null = null;
    let puts = 0;
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/repos/dev/data') && (!init || !init.method || init.method === 'GET')) return new Response('{}', { status: 200 });
      if (url.includes(`/contents/${SYNC_FILE}`) && (!init || !init.method || init.method === 'GET')) {
        if (!stored) return new Response('{}', { status: 404 });
        return new Response(JSON.stringify({ content: stored.content, sha: stored.sha, encoding: 'base64' }), { status: 200 });
      }
      if (init?.method === 'PUT') {
        puts++;
        const body = JSON.parse(String(init.body)) as { content: string };
        stored = { content: body.content, sha: `sha${puts}` };
        return new Response(JSON.stringify({ content: { sha: stored.sha } }), { status: 201 });
      }
      return new Response('fail', { status: 500 });
    };
    const opts = { owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake };
    const first = await syncWithGithub(local, opts);
    expect(first.pushed).toBe(true);
    expect(puts).toBe(1);
    const pulled = await pullCollection(opts);
    expect(pulled.data?.collections[0].description).toBe(note);
    expect(pulled.data?.collections[0].name).toBe(title);
    expect(pulled.data?.collections[0].cards[0].note).toBe(mark);
    expect(pulled.data?.trunks[0].name).toBe(title);
    const second = await syncWithGithub(pulled.data!, opts);
    expect(second.pushed).toBe(false);
    expect(puts).toBe(1);
  });
});

describe('repair mojibake from an earlier Latin-1 sync', () => {
  it('repairs Â· and â€“ (and a double-encoded Â·) and leaves clean text alone', () => {
    expect(repairMojibakeString('DEMX-EN001  Â·  Demo Â· $1.30')).toBe('DEMX-EN001  ·  Demo · $1.30');
    expect(repairMojibakeString('Trunk Vol. 3 â€“ Dragon')).toBe('Trunk Vol. 3 – Dragon');
    const atobDash = 'Trunk Vol. 3 ' + String.fromCharCode(0xe2, 0x80, 0x93) + ' Dragon';
    expect(repairMojibakeString(atobDash)).toBe('Trunk Vol. 3 – Dragon');
    expect(repairMojibakeString('Ã‚Â·')).toBe('·');
    expect(repairMojibakeString('already · and – are fine')).toBe('already · and – are fine');
    expect(repairMojibakeString('plain ASCII note')).toBe('plain ASCII note');
  });
  it('repairs a loaded collection document and is a no-op when nothing is garbled', () => {
    const garbled: AppData = {
      version: 1, trunks: [{ name: 'Trunk Vol. 3 â€“ Dragon', sets: [] }], updatedAt: '2026-12-06T00:00:00.000Z',
      collections: [{
        id: 'a', name: 'Demo', kind: 'set', source: 'sheet', description: 'Foo Â· bar',
        cards: [card({ id: 'a:0', name: 'Foo', number: 'A-001', note: 'DEMX-EN001  Â·  Demo', owned: true })],
      }],
    };
    const { data, changed } = repairCollectionData(garbled);
    expect(changed).toBe(true);
    expect(data.collections[0].description).toBe('Foo · bar');
    expect(data.collections[0].cards[0].note).toBe('DEMX-EN001  ·  Demo');
    expect(data.trunks[0].name).toBe('Trunk Vol. 3 – Dragon');
    const again = repairCollectionData(data);
    expect(again.changed).toBe(false);
    expect(again.data).toBe(data);
  });
});

describe('compactForSync and skip-PUT shrink', () => {
  it('sets cardsLoaded false when a catalog list is stripped down to ticks', () => {
    const data: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
      collections: [{
        id: 'set', name: 'Dawn of Majesty', kind: 'set', source: 'YGOPRODeck', origin: 'catalog',
        officialCount: 101, cardsLoaded: true,
        cards: [
          card({ id: 's:0', name: 'Owned', number: 'DAMA-EN001', owned: true, ownedUpdatedAt: '2026-12-06T00:00:00.000Z' }),
          card({ id: 's:1', name: 'Needed', number: 'DAMA-EN002', owned: false }),
        ],
      }],
    };
    const compact = compactForSync(data);
    expect(compact.collections[0].cards).toHaveLength(1);
    expect(compact.collections[0].cardsLoaded).toBe(false);
  });
  it('still PUTs when the remote only differs by rebuildable catalog lists', async () => {
    const tick = card({ id: 's:0', name: 'Owned', number: 'DAMA-EN001', owned: true, ownedUpdatedAt: '2026-12-06T00:00:00.000Z' });
    const filler = card({ id: 's:1', name: 'Needed', number: 'DAMA-EN002', owned: false });
    const local: AppData = {
      version: 1, trunks: [], updatedAt: '2026-12-06T00:00:00.000Z',
      collections: [{
        id: 'set', name: 'Dawn of Majesty', kind: 'set', source: 'YGOPRODeck', origin: 'catalog',
        officialCount: 101, cardsLoaded: true, cards: [tick, filler],
      }],
    };
    const remote: AppData = local;
    expect(hasRebuildableCardLists(remote)).toBe(true);
    let puts = 0;
    const fake: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/repos/dev/data') && (!init || !init.method || init.method === 'GET')) return new Response('{}', { status: 200 });
      if (url.includes(`/contents/${SYNC_FILE}`) && (!init || !init.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ content: encodeUtf8Base64(JSON.stringify(remote)), sha: 'sha1', encoding: 'base64' }), { status: 200 });
      }
      if (init?.method === 'PUT') {
        puts++;
        const body = JSON.parse(String(init.body)) as { content: string };
        const uploaded = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8')) as AppData;
        expect(uploaded.collections[0].cards).toHaveLength(1);
        expect(uploaded.collections[0].cardsLoaded).toBe(false);
        return new Response(JSON.stringify({ content: { sha: 'sha2' } }), { status: 200 });
      }
      return new Response('fail', { status: 500 });
    };
    const res = await syncWithGithub(local, { owner: 'dev', repo: 'data', token: 'github_pat_TESTONLY', fetch: fake });
    expect(res.pushed).toBe(true);
    expect(puts).toBe(1);
  });
});
