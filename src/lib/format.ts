export function formatAz(iso?: string | null, withTime = true): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const opts: Intl.DateTimeFormatOptions = { timeZone: 'America/Phoenix', dateStyle: 'medium' };
  if (withTime) opts.timeStyle = 'short';
  return `${d.toLocaleString('en-US', opts)} America/Phoenix`;
}

/** "Dec 6, 2026" in the device's zone. */
export function shortDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
