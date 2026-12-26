import { useEffect, useState } from 'react';
import { scanToast } from '../lib/scan-flow';

/** Short confirmation after a scan marked something, with Undo. Goes away by itself. */
export function ScanToast() {
  const [, force] = useState(0);
  useEffect(() => scanToast.subscribe(() => force((n) => n + 1)), []);
  const t = scanToast.get();
  useEffect(() => {
    if (!t) return;
    const id = window.setTimeout(() => scanToast.set(null), 6000);
    return () => window.clearTimeout(id);
  }, [t]);
  if (!t) return null;
  return (
    <div className="scan-toast" role="status">
      <span className="scan-toast-text">{t.text}</span>
      {t.undo && <button type="button" className="btn ghost small" onClick={() => { t.undo!(); scanToast.set(null); }}>Undo</button>}
      <button type="button" className="scan-toast-x" aria-label="Dismiss" onClick={() => scanToast.set(null)}>×</button>
    </div>
  );
}
