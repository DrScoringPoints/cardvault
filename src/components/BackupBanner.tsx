import { useEffect, useState } from 'react';
import { backupDocument } from '../lib/backup';
import { BACKUP_EVENT, needsExportReminder, recordExport, snoozeBackupReminder } from '../lib/settings';
import { hasExportableData } from '../lib/stats';
import { useStore } from '../lib/useStore';

export function BackupBanner() {
  const { state } = useStore();
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    window.addEventListener(BACKUP_EVENT, on);
    return () => window.removeEventListener(BACKUP_EVENT, on);
  }, []);
  const has = hasExportableData(state.data.collections);
  if (!state.loaded || !needsExportReminder(has)) return null;
  const exportNow = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(backupDocument(state.data), null, 1)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `cardvault-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url);
    recordExport();
  };
  return (
    <div className="banner" role="status">
      <span>No JSON backup in the last 14 days. Export a copy so you don't lose your ticks.</span>
      <button className="btn primary" onClick={exportNow}>Export backup now</button>
      <button className="btn ghost" onClick={() => snoozeBackupReminder()}>Remind me in 7 days</button>
    </div>
  );
}
