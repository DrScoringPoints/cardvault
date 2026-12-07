interface NativeShare { shareText?(title: string, text: string): void }

/** Share plain text: Android share sheet, Web Share, or clipboard. Returns how it went so the UI can show a fallback box. */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  const native = (window as unknown as { CardVaultShops?: NativeShare }).CardVaultShops;
  if (native?.shareText) { native.shareText(title, text); return 'shared'; }
  try {
    if (navigator.share) { await navigator.share({ title, text }); return 'shared'; }
  } catch (e) { if ((e as Error).name === 'AbortError') return 'shared'; }
  try { await navigator.clipboard.writeText(text); return 'copied'; } catch { return 'failed'; }
}
