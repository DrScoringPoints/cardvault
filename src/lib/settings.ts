const ART_KEY = 'cardvault-show-art';
const EXPORT_KEY = 'cardvault-last-export';
const SNOOZE_KEY = 'cardvault-backup-snooze';
const REPO_KEY = 'cardvault-github-repo';
const TOKEN_KEY = 'cardvault-github-token';
const AUTO_KEY = 'cardvault-github-autosync';
const SYNCED_KEY = 'cardvault-last-sync';

export const DEFAULT_SYNC_REPO = 'DrScoringPoints/cardvault-data';
export const EXPORT_REMINDER_MS = 14 * 24 * 3600 * 1000;
export const BACKUP_SNOOZE_MS = 7 * 24 * 3600 * 1000;
export const BACKUP_EVENT = 'cardvault-backup';
export const SYNC_SETTINGS_EVENT = 'cardvault-sync-settings';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* quota / private mode */ }
};

function emit(name: string) {
  try { window.dispatchEvent(new Event(name)); } catch { /* not in a window */ }
}

export function getShowArt(): boolean { return read(ART_KEY) !== '0'; }
export function setShowArt(on: boolean) { write(ART_KEY, on ? '1' : '0'); }

export function getLastExportAt(): string | null { return read(EXPORT_KEY); }

/** Record a successful JSON export or GitHub Sync as a backup, and hide the reminder immediately. */
export function recordBackup() {
  write(EXPORT_KEY, new Date().toISOString());
  write(SNOOZE_KEY, null);
  emit(BACKUP_EVENT);
}
export function recordExport() { recordBackup(); }

export function snoozeBackupReminder(ms = BACKUP_SNOOZE_MS) {
  write(SNOOZE_KEY, new Date(Date.now() + ms).toISOString());
  emit(BACKUP_EVENT);
}

export function getBackupSnoozeUntil(): string | null { return read(SNOOZE_KEY); }

export function needsExportReminder(hasData: boolean, now = Date.now()): boolean {
  if (!hasData) return false;
  const snooze = read(SNOOZE_KEY);
  if (snooze) {
    const s = Date.parse(snooze);
    if (Number.isFinite(s) && s > now) return false;
  }
  const at = getLastExportAt();
  if (!at) return true;
  const t = Date.parse(at);
  return !Number.isFinite(t) || now - t > EXPORT_REMINDER_MS;
}

export function getSyncRepo(): string { return (read(REPO_KEY) || DEFAULT_SYNC_REPO).trim() || DEFAULT_SYNC_REPO; }
export function setSyncRepo(repo: string) { write(REPO_KEY, repo.trim() || DEFAULT_SYNC_REPO); }

/** Fine-grained PAT, stored only in this browser. Never log, never put in backups. */
export function getSyncToken(): string { return read(TOKEN_KEY) ?? ''; }
export function setSyncToken(token: string) { write(TOKEN_KEY, token.trim() || null); emit(SYNC_SETTINGS_EVENT); }
export function forgetSyncToken() { write(TOKEN_KEY, null); emit(SYNC_SETTINGS_EVENT); }

/** Auto-sync is off unless the user opts in. */
export function getAutoSync(): boolean { return read(AUTO_KEY) === '1'; }
export function setAutoSync(on: boolean) { write(AUTO_KEY, on ? '1' : '0'); emit(SYNC_SETTINGS_EVENT); }

export function getLastSyncAt(): string | null { return read(SYNCED_KEY); }
export function recordSync() { write(SYNCED_KEY, new Date().toISOString()); }

/** Drop the token and auto-sync flag. The repo name is left as a preference. */
export function forgetSyncSecrets() {
  write(TOKEN_KEY, null);
  write(AUTO_KEY, null);
  write(SYNCED_KEY, null);
  emit(SYNC_SETTINGS_EVENT);
}
