import { useEffect, useState } from 'react';
import { go } from '../lib/useHash';
import { useStore } from '../lib/useStore';
import { resolveScan, scanPath, typedCode } from '../lib/set-code-scan';

/** The Android app's camera bridge (see ScanBridge.kt). Missing in a normal browser. */
interface ScanNative { start: () => void }
type CvWindow = Window & { CardVaultScan?: ScanNative; __cvScanCb?: (r: { status: string; codes?: string[] }) => void };
const native = () => (window as CvWindow).CardVaultScan;

type Phase = 'idle' | 'camera' | 'checking' | 'edit';

/** Camera button next to the search bar. It only reads a set code and opens that card's page; it never marks anything. */
export function ScanButton() {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');

  const close = () => { setOpen(false); setPhase('idle'); };

  const lookUp = async (texts: string[], fromCamera: boolean) => {
    setPhase('checking'); setMsg('');
    const r = await resolveScan(texts, state.data.collections);
    if (r.name) { setOpen(false); setPhase('idle'); go(scanPath(r.name, r.code)); return; }
    setText(r.code || texts[0] || '');
    setMsg(r.code
      ? `Read ${r.code}, but no card has that code. Fix it below and open the card.`
      : fromCamera ? "Couldn't read a set code. Scan again or type it below." : 'Type a set code like MAMS-EN007.');
    setPhase('edit');
  };

  const scan = () => {
    const n = native();
    if (!n) { setPhase('edit'); setMsg('Camera scanning works in the Android app. You can type a set code here.'); return; }
    setPhase('camera'); setMsg('');
    n.start();
  };

  const onOpen = () => { setOpen(true); setText(''); scan(); };

  useEffect(() => {
    if (!open) return;
    const w = window as CvWindow;
    w.__cvScanCb = (r) => {
      if (r.status === 'codes' && r.codes?.length) void lookUp(r.codes, true);
      else if (r.status === 'denied') { setPhase('edit'); setMsg('Camera access is off for CardVault. Allow it in Android Settings → Apps → CardVault → Permissions, or type the code below.'); }
      else if (r.status === 'error') { setPhase('edit'); setMsg("The camera couldn't start. You can type the code below."); }
      else { setOpen(false); setPhase('idle'); }
    };
    return () => { delete w.__cvScanCb; };
  });

  const openTyped = () => { const c = typedCode(text); if (c) void lookUp([c], false); };

  return (
    <>
      <button className="btn top-scan" onClick={onOpen} aria-label="Scan a card's set code">📷</button>
      {open && (
        <div className="modal-back" onClick={close}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Scan a card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(460px, 100%)' }}>
            <button className="modal-x" onClick={close} aria-label="Close">×</button>
            <h2>Scan a card</h2>
            {phase === 'camera' && <p className="muted small">Camera is open. Line up the set code (like MAMS-EN007) in the box.</p>}
            {phase === 'checking' && <p className="muted small">Finding that card…</p>}
            {msg && <p className="warn small">{msg}</p>}
            <label className="small muted" htmlFor="scan-code">Set code</label>
            <input className="input grow" id="scan-code" value={text} placeholder="MAMS-EN007" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && openTyped()} />
            <div className="hero-actions" style={{ justifyContent: 'flex-end' }}>
              <button className="btn ghost" onClick={close}>Close</button>
              {native() && <button className="btn ghost" onClick={scan}>Scan again</button>}
              <button className="btn primary" disabled={!text.trim() || phase === 'checking'} onClick={openTyped}>Open card</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
