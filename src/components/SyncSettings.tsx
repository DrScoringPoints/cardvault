import { useEffect, useState } from 'react';
import { DEFAULT_SYNC_REPO, forgetSyncToken, getAutoSync, getLastSyncAt, getSyncRepo, getSyncToken, recordBackup, recordSync, setAutoSync, setSyncRepo, setSyncToken, SYNC_SETTINGS_EVENT } from '../lib/settings';
import { parseOwnerRepo, syncWithGithub } from '../lib/sync';
import { useStore } from '../lib/useStore';
import { formatAz } from '../lib/format';

export function SyncSettings() {
  const { state, dispatch, dataRef } = useStore();
  const [repo, setRepo] = useState(getSyncRepo);
  const [token, setToken] = useState('');
  const [hasToken, setHasToken] = useState(() => Boolean(getSyncToken()));
  const [auto, setAuto] = useState(getAutoSync);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [last, setLast] = useState(getLastSyncAt);

  useEffect(() => {
    const on = () => { setHasToken(Boolean(getSyncToken())); setAuto(getAutoSync()); setLast(getLastSyncAt()); };
    window.addEventListener(SYNC_SETTINGS_EVENT, on);
    return () => window.removeEventListener(SYNC_SETTINGS_EVENT, on);
  }, []);

  const saveRepo = (v: string) => { setRepo(v); try { parseOwnerRepo(v); setSyncRepo(v); setMsg(null); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } };
  const saveToken = () => {
    if (!token.trim()) return;
    setSyncToken(token.trim());
    setHasToken(true);
    setToken('');
    setMsg({ ok: true, text: 'Token saved on this device only. It is never put in a backup or log.' });
  };
  const forget = () => { forgetSyncToken(); setHasToken(false); setToken(''); setMsg({ ok: true, text: 'Token forgotten on this device.' }); };
  const sync = async () => {
    setBusy(true); setMsg(null);
    try {
      const { owner, repo: r } = parseOwnerRepo(getSyncRepo());
      const t = getSyncToken();
      if (!t) throw new Error('Add a GitHub token first.');
      const res = await syncWithGithub(() => dataRef.current, { owner, repo: r, token: t });
      dispatch({ type: 'applyRemote', data: res.data });
      recordSync();
      recordBackup();
      setLast(new Date().toISOString());
      setMsg({ ok: true, text: res.created ? `Created ${r}/collection.json and uploaded your collection.` : res.pushed ? `Synced with ${owner}/${r}.` : `Already in sync with ${owner}/${r}.` });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  return (
    <section className="panel" id="sync">
      <h2>Sync</h2>
      <p className="muted small">Share this collection with your other devices through a private GitHub repo. Each device needs the token pasted in once — the phone does not inherit it from your computer. The token stays on this device only — it is never exported in a backup, never written to the repo, and never logged.</p>
      <label className="field-label" htmlFor="sync-repo">Repository (owner/repo)</label>
      <input id="sync-repo" className="input grow" value={repo} placeholder={DEFAULT_SYNC_REPO} onChange={(e) => saveRepo(e.target.value)} />
      <label className="field-label" htmlFor="sync-token">Fine-grained personal access token</label>
      <div className="hero-actions" style={{ justifyContent: 'flex-start' }}>
        <input id="sync-token" className="input grow" type="password" autoComplete="off" placeholder={hasToken ? 'Token saved — paste a new one to replace it' : 'github_pat_…'}
          value={token} onChange={(e) => setToken(e.target.value)} />
        <button className="btn" disabled={!token.trim()} onClick={saveToken}>Save token</button>
        <button className="btn ghost" disabled={!hasToken} onClick={forget}>Forget token</button>
      </div>
      <label className="check-label tap-target">
        <input type="checkbox" checked={auto} onChange={(e) => { setAutoSync(e.target.checked); setAuto(e.target.checked); }} />
        Auto-sync on open and after changes (off unless you turn it on)
      </label>
      <div className="hero-actions" style={{ justifyContent: 'flex-start' }}>
        <button className="btn primary" onClick={() => void sync()} disabled={busy || !hasToken}>{busy ? 'Syncing…' : 'Sync now'}</button>
        {last && <span className="muted small">Last synced {formatAz(last)}</span>}
      </div>
      {msg && <div className={`notice ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</div>}
      {!state.data.collections.length && <p className="muted small">There's nothing to upload yet. Import a sheet, load the catalog, or create a collection first.</p>}
    </section>
  );
}

export async function runAutoSync(getData: () => import('../lib/types').AppData, apply: (d: import('../lib/types').AppData) => void): Promise<string | null> {
  const t = getSyncToken();
  if (!t) return null;
  const { owner, repo: r } = parseOwnerRepo(getSyncRepo());
  const res = await syncWithGithub(getData, { owner, repo: r, token: t });
  apply(res.data);
  recordSync();
  recordBackup();
  return null;
}
