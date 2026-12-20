import { useRef, useState } from 'react';
import { useStore, clearAllData } from '../lib/useStore';
import { readFiles } from '../lib/files';
import { importSheets, mergeImport, type ImportResult } from '../lib/importer';
import { demoImport } from '../lib/demo';
import { emptyData } from '../lib/types';
import { backupDocument, parseBackup } from '../lib/backup';
import { getShowArt, recordExport, setShowArt as saveShowArt } from '../lib/settings';
import {
  BINDER_SORT_OPTIONS,
  getDefaultBinderSort,
  getDefaultSetSort,
  setDefaultBinderSort,
  setDefaultSetSort,
  VAULT_SET_SORT_OPTIONS,
  type BinderCardSort,
  type VaultSetSort,
} from '../lib/sort-prefs';
import { userFacingCollectionCount } from '../lib/stats';
import { go } from '../lib/useHash';
import { SyncSettings } from './SyncSettings';
import { BackupBanner } from './BackupBanner';

export function DataPage() {
  const { state, dispatch } = useStore();
  const [pending, setPending] = useState<ImportResult | null>(null);
  const [keep, setKeep] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [drag, setDrag] = useState(false);
  const [showArt, setShowArt] = useState(getShowArt);
  const [defaultSetSort, setDefaultSetSortState] = useState<VaultSetSort>(getDefaultSetSort);
  const [defaultBinderSort, setDefaultBinderSortState] = useState<BinderCardSort>(getDefaultBinderSort);
  const [sortSaved, setSortSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const existing = userFacingCollectionCount(state.data.collections);
  const [syncKey, setSyncKey] = useState(0);

  const handle = async (files: File[]) => {
    setMsg(null);
    try {
      const res = importSheets(await readFiles(files));
      if (!res.collections.length) throw new Error('No card tables found. Export the tabs that have an "Owned" column (e.g. Download → Microsoft Excel .xlsx from Google Sheets).');
      setPending(res);
    } catch (e) { setPending(null); setMsg({ ok: false, text: (e as Error).message }); }
  };
  const apply = () => {
    if (!pending) return;
    dispatch({ type: 'replace', data: mergeImport(state.data, pending, keep) });
    setMsg({ ok: true, text: `Imported ${pending.collections.length} collections.` });
    setPending(null);
    go('/');
  };
  const exportJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(backupDocument(state.data), null, 1)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `cardvault-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url);
    recordExport();
  };
  const importJson = async (f: File) => {
    setMsg(null);
    try {
      let raw: unknown;
      try { raw = JSON.parse(await f.text()); }
      catch { throw new Error('That file is not valid JSON.'); }
      const d = parseBackup(raw);
      if (existing) {
        const ok = confirm(`This replaces your ${existing} collection${existing === 1 ? '' : 's'} with ${d.collections.length} collection${d.collections.length === 1 ? '' : 's'} from the backup. Continue?`);
        if (!ok) { setMsg({ ok: false, text: 'Restore cancelled. Your current collection was left as it is.' }); return; }
      }
      dispatch({ type: 'replace', data: d });
      setMsg({ ok: true, text: `Restored ${d.collections.length} collections from backup.` });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };
  const loadSample = () => {
    if (existing) {
      const ok = confirm(`This replaces your ${existing} collection${existing === 1 ? '' : 's'} with the made-up sample data. Your current collection will be overwritten. Continue?`);
      if (!ok) { setMsg({ ok: false, text: 'Sample data was not loaded. Your current collection was left as it is.' }); return; }
    }
    dispatch({ type: 'replace', data: mergeImport(emptyData(), demoImport(), false) });
    setMsg({ ok: true, text: 'Loaded made-up sample data.' });
    go('/');
  };
  const totalCards = state.data.collections.reduce((a, c) => a + c.cards.length, 0);

  return (
    <>
      <h1 className="title">Vault Settings &amp; Backup</h1>
      <BackupBanner />
      {msg && <div className={`notice ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</div>}

      <section className="panel" aria-label="Default sorting preferences">
        <h2>Default Sorting</h2>
        <p className="muted small">Remembered across app restarts. You can still switch sorting temporarily inside any shelf or collection without changing these defaults.</p>
        <div className="settings-sort-grid">
          <label className="settings-sort-field" htmlFor="setting-default-set-sort">
            <span className="settings-sort-label">Default Set Sort (Vault Shelves)</span>
            <select
              id="setting-default-set-sort"
              className="input"
              value={defaultSetSort}
              onChange={(e) => {
                const next = e.target.value as VaultSetSort;
                setDefaultSetSort(next);
                setDefaultSetSortState(next);
                setSortSaved(true);
              }}
            >
              {VAULT_SET_SORT_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </label>
          <label className="settings-sort-field" htmlFor="setting-default-binder-sort">
            <span className="settings-sort-label">Default Binder / Collection Sort</span>
            <select
              id="setting-default-binder-sort"
              className="input"
              value={defaultBinderSort}
              onChange={(e) => {
                const next = e.target.value as BinderCardSort;
                setDefaultBinderSort(next);
                setDefaultBinderSortState(next);
                setSortSaved(true);
              }}
            >
              {BINDER_SORT_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </label>
        </div>
        {sortSaved && <p className="muted small settings-sort-saved" role="status">Default sort saved — remembered across restarts.</p>}
      </section>

      <section className="panel">
        <h2>Import from your spreadsheet</h2>
        <p className="muted small">In Google Sheets: <b>File → Download → Microsoft Excel (.xlsx)</b> imports every tab at once, or download individual tabs as <b>.csv</b>. Files are read on this device and never uploaded anywhere.</p>
        <div className={`drop ${drag ? 'drag' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); handle([...e.dataTransfer.files]); }}
          onClick={() => fileRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && fileRef.current?.click()}>
          <div>📥 Drop .xlsx / .csv here or <u>browse</u></div>
          <input ref={fileRef} id="sheet-file" type="file" accept=".xlsx,.csv" multiple hidden onChange={(e) => e.target.files && handle([...e.target.files])} />
        </div>
        {pending && (
          <div className="preview">
            <h3>Found {pending.collections.length} collections{pending.trunks.length ? ` and ${pending.trunks.length} trunk volumes` : ''}</h3>
            <table>
              <thead><tr><th>Collection</th><th>Type</th><th>Cards</th><th>Owned</th><th>Sections</th></tr></thead>
              <tbody>
                {pending.summary.collections.map((c) => <tr key={c.id}><td>{c.name}</td><td>{c.kind}</td><td>{c.cards}</td><td>{c.owned}</td><td>{c.groups || '—'}</td></tr>)}
              </tbody>
            </table>
            {pending.summary.skippedTabs.length > 0 && <p className="muted small">Skipped tabs without a card table: {pending.summary.skippedTabs.join(', ')}</p>}
            <label className="check-label"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep owned ticks I've made in the app for cards already tracked</label>
            <div className="hero-actions">
              <button className="btn primary" onClick={apply}>Import {pending.collections.reduce((a, c) => a + c.cards.length, 0).toLocaleString()} cards</button>
              <button className="btn ghost" onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Backup</h2>
        <p className="muted small">Your data ({totalCards.toLocaleString()} cards) lives only on this device. Export a JSON backup now and then, especially before clearing your data.</p>
        <div className="hero-actions">
          <button className="btn" onClick={exportJson} disabled={!totalCards}>Export backup (JSON)</button>
          <button className="btn" onClick={() => backupRef.current?.click()}>Restore from backup</button>
          <input ref={backupRef} id="backup-file" type="file" accept=".json,application/json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importJson(f); }} />
        </div>
      </section>

      <SyncSettings key={syncKey} />

      <section className="panel">
        <h2>Other</h2>
        <label className="check-label">
          <input type="checkbox" checked={showArt} onChange={(e) => { const on = e.target.checked; saveShowArt(on); setShowArt(on); }} />
          Show card art (loaded from YGOPRODeck when you open a card)
        </label>
        <div className="hero-actions">
          <button className="btn" onClick={loadSample}>Load sample data</button>
          <button className="btn danger" disabled={!totalCards}
            onClick={async () => {
              if (!confirm('Remove ALL collections from this device? This also forgets the GitHub Sync token saved on this device. Export a backup first if you want to keep your collection.')) return;
              dispatch({ type: 'replace', data: emptyData() });
              await clearAllData();
              setSyncKey((n) => n + 1);
              setMsg({ ok: true, text: 'All collection data, cached card text, and the Sync token were cleared.' });
            }}>
            Clear all my data
          </button>
        </div>
      </section>
    </>
  );
}
