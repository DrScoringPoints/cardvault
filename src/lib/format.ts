export function formatAz(iso?: string | null, withTime = true): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const opts: Intl.DateTimeFormatOptions = { timeZone: 'America/Phoenix', dateStyle: 'medium' };
  if (withTime) opts.timeStyle = 'short';
  return `${d.toLocaleString('en-US', opts)} America/Phoenix`;
}
