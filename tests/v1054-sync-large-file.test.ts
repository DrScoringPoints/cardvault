import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isGithubFileEnvelope, pullCollection, syncWithGithub } from '../src/lib/sync';
import type { AppData, Card, Collection } from '../src/lib/types';

// Same top-level structure as the real cardvault-data/collection.json (version 1, collections, trunks, updatedAt,
// trashed, gainsSince, snapshots, priceMarks, browse), with sample cards.
const remoteText = readFileSync('tests/fixtures/sync-remote-v1-sample.json', 'utf8');
const SHA = 'aaaa1111bbbb2222cccc3333dddd4444eeee5555';

/** GitHub's contents metadata for a file over 1 MB: 200, empty content, encoding "none". */
const envelope = (sha = SHA) => JSON.stringify({
  name: 'collection.json', path: 'collection.json', sha, size: 1054652,
  url: 'https://api.github.com/repos/o/d/contents/collection.json', html_url: 'https://github.com/o/d/blob/main/collection.json',
  git_url: `https://api.github.com/repos/o/d/git/blobs/${sha}`,
  download_url: 'https://raw.githubusercontent.com/o/d/main/collection.json?token=SAMPLE',
  type: 'file', content: '', encoding: 'none', _links: { self: '', git: '', html: '' },
});

type Behaviour = {
  contentsRaw?: 'file' | 'envelope' | 403;
  blobRaw?: 'file' | 'envelope' | 404;
  blobJson?: 'base64' | 'none';
  download?: 'file' | 'cors-fail';
  putStatus?: number;
};

function fakeGithub(b: Behaviour) {
  const calls: string[] = [];
  const puts: string[] = [];
  const f: typeof fetch = async (input, init) => {
    const url = String(input);
    const accept = new Headers(init?.headers).get('Accept') ?? '';
    const method = init?.method ?? 'GET';
    if (url === 'https://api.github.com/repos/o/d') return new Response('{"private":true}', { status: 200 });
    if (url.endsWith('/contents/collection.json')) {
      if (method === 'PUT') {
        calls.push('PUT');
        const body = JSON.parse(String(init?.body)) as { content: string };
        puts.push(Buffer.from(body.content, 'base64').toString('utf8'));
        return new Response(JSON.stringify({ content: { sha: 'newsha' } }), { status: b.putStatus ?? 200 });
      }
      if (accept.includes('raw')) { calls.push('contents-raw'); const r = b.contentsRaw ?? 'envelope'; return r === 403 ? new Response('{}', { status: 403 }) : new Response(r === 'file' ? remoteText : envelope(), { status: 200 }); }
      calls.push('contents-json');
      return new Response(envelope(), { status: 200 });
    }
    if (url.endsWith('/contents/')) return new Response(JSON.stringify([{ name: 'collection.json', sha: SHA }]), { status: 200 });
    if (url.includes('/git/trees/')) return new Response(JSON.stringify({ tree: [{ path: 'collection.json', sha: SHA }] }), { status: 200 });
    if (url.includes('/git/blobs/')) {
      if (accept.includes('raw')) { calls.push('blob-raw'); const r = b.blobRaw ?? 'file'; return r === 404 ? new Response('{}', { status: 404 }) : new Response(r === 'file' ? remoteText : envelope(), { status: 200 }); }
      calls.push('blob-json');
      if (b.blobJson === 'none') return new Response(JSON.stringify({ sha: SHA, content: '', encoding: 'none' }), { status: 200 });
      return new Response(JSON.stringify({ sha: SHA, content: Buffer.from(remoteText).toString('base64'), encoding: 'base64' }), { status: 200 });
    }
    if (url.startsWith('https://raw.githubusercontent.com')) {
      calls.push('download_url');
      if ((b.download ?? 'cors-fail') === 'cors-fail') throw new TypeError('Failed to fetch');
      return new Response(remoteText, { status: 200 });
    }
    return new Response('unexpected', { status: 500 });
  };
  return { f, calls, puts };
}

describe('sync reads collection.json over 1 MB (GitHub contents API returns only metadata)', () => {
  it('recognises the GitHub metadata envelope and never treats it as a backup', () => {
    expect(isGithubFileEnvelope(JSON.parse(envelope()))).toBe(true);
    expect(isGithubFileEnvelope(JSON.parse(remoteText))).toBe(false);
  });

  it('reads the file through the blob API when the contents raw request returns the envelope (the phone error)', async () => {
    const { f, calls } = fakeGithub({ contentsRaw: 'envelope' });
    const pulled = await pullCollection({ owner: 'o', repo: 'd', token: 't', fetch: f });
    expect(pulled.fileMissing).toBe(false);
    expect(pulled.sha).toBe(SHA);
    expect(pulled.data?.version).toBe(1);
    expect(pulled.data?.collections.map((c) => c.id)).toEqual(['maze-of-muertos', 'sample-binder']);
    expect(calls[0]).toBe('contents-json');
    expect(calls).toContain('blob-raw');
  });

  it('falls back to contents raw, then blob base64, when blob raw is unavailable', async () => {
    const a = fakeGithub({ blobRaw: 404, contentsRaw: 'file' });
    expect((await pullCollection({ owner: 'o', repo: 'd', token: 't', fetch: a.f })).data?.collections).toHaveLength(2);
    const b = fakeGithub({ blobRaw: 404, contentsRaw: 'envelope', blobJson: 'base64' });
    expect((await pullCollection({ owner: 'o', repo: 'd', token: 't', fetch: b.f })).data?.collections).toHaveLength(2);
    expect(b.calls).toContain('blob-json');
  });

  it('a download_url CORS failure does not stop the blob fallback', async () => {
    const { f } = fakeGithub({ blobRaw: 'file', download: 'cors-fail' });
    expect((await pullCollection({ owner: 'o', repo: 'd', token: 't', fetch: f })).data?.collections).toHaveLength(2);
  });

  it('when no source returns the file, sync fails clearly and writes nothing', async () => {
    const { f, puts } = fakeGithub({ blobRaw: 404, contentsRaw: 'envelope', blobJson: 'none', download: 'cors-fail' });
    await expect(syncWithGithub({ version: 1, collections: [], trunks: [], updatedAt: '' }, { owner: 'o', repo: 'd', token: 't', fetch: f }))
      .rejects.toThrow(/larger than 1 MB/);
    expect(puts).toHaveLength(0);
  });
});

describe('sync merges the phone (newer) with the remote (older) and pushes the merge', () => {
  const card = (p: Partial<Card> & { id: string; number: string; name: string }): Card => ({ rarity: 'Rare', price: null, owned: false, ...p });
  const binder = (cards: Card[]): Collection => ({ id: 'sample-binder', name: 'Sample Binder', kind: 'binder', source: 'Binder', cards });
  // Phone: marked Sample Card B after the last sync, plus a new Sample Card C.
  const phone: AppData = {
    version: 1, trunks: [], updatedAt: '2026-12-07T20:00:00.000Z',
    collections: [binder([
      card({ id: 'p0', number: 'AAA-EN001', name: 'Sample Card A', owned: true, ownedUpdatedAt: '2026-12-06T20:00:00.000Z' }),
      card({ id: 'p1', number: 'AAA-EN002', name: 'Sample Card B', owned: true, ownedUpdatedAt: '2026-12-07T18:00:00.000Z' }),
      card({ id: 'p2', number: 'AAA-EN003', name: 'Sample Card C', owned: true, ownedUpdatedAt: '2026-12-07T19:00:00.000Z' }),
    ])],
  };

  it('phone marks newer than the remote survive, remote-only data is kept, and the merged file is pushed', async () => {
    const { f, puts } = fakeGithub({ contentsRaw: 'envelope' });
    const res = await syncWithGithub(() => phone, { owner: 'o', repo: 'd', token: 't', fetch: f });
    const owned = (d: AppData) => d.collections.flatMap((c) => c.cards.filter((x) => x.owned).map((x) => x.name)).sort();
    expect(owned(res.data)).toEqual(['Sample Card A', 'Sample Card B', 'Sample Card C']);
    expect(res.data.collections.map((c) => c.id)).toContain('maze-of-muertos'); // remote-only collection kept
    expect(res.pushed).toBe(true);
    expect(puts).toHaveLength(1);
    const pushed = JSON.parse(puts[0]) as AppData;
    expect(pushed.version).toBe(1);
    expect(owned(pushed)).toEqual(['Sample Card A', 'Sample Card B', 'Sample Card C']);
  });
});
