import { useEffect, useState } from 'react';
import { go } from '../lib/useHash';
import { useStore } from '../lib/useStore';
import { resolveScan, scanPath, typedCode } from '../lib/set-code-scan';
import { getCardInfo } from '../lib/ygo';
import { rowKey } from '../lib/row-identity';
import { REOPEN_CAMERA, asPrinting, nativeScan, openCamera, scanTargets, scanToast, scanVersions, targetOwnsVersion } from '../lib/scan-flow';

/** The Android app's camera bridge (see ScanBridge.kt). Missing in a normal browser. */
type CvWindow = Window & { __cvScanCb?: (r: { status: string; codes?: string[] }) => void };
const native = () => nativeScan();

type Phase = 'idle' | 'camera' | 'checking' | 'edit';

/** Camera button next to the search bar. It reads a set code and opens that card's page. If the code has only one version and one collection row can take it, that version is marked owned (or gets one more copy) right away and the camera opens again. */
export function ScanButton() {
  const { state, dispatch, dataRef } = useStore();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');


  /**
   * Exactly one version of the scanned code, and exactly one collection row that can take it: mark it (or +1 copy) and go back to the camera.
   * Anything else opens the card page so he can pick.
   */
  const autoAdd = async (name: string, code: string): Promise<boolean> => {
    let info = null;
    try { info = await getCardInfo(name); } catch { return false; }
    if (!info) return false;
    const targets = scanTargets(name, code, dataRef.current.collections);
    if (targets.length !== 1) return false;
    const t = targets[0];
    const versions = scanVersions(code, info.printings, t.card.printings ?? []);
    if (versions.length !== 1) return false;
    const v = versions[0];
    const before = t.card;
    const owned = targetOwnsVersion(t, v);
    const key = rowKey(t.card);
    if (owned) dispatch({ type: 'extraRarity', collectionId: t.col.id, cardId: t.card.id, rowKey: key, printingId: v.id, op: 'copy' });
    else dispatch({ type: 'setOwnedPrinting', collectionId: t.col.id, cardId: t.card.id, rowKey: key, printingId: v.id, printing: asPrinting(v), addRarity: true });
    scanToast.set({
      text: `${owned ? 'Added a copy of' : 'Added'} ${name} ${code} ${v.rarity}`,
      undo: () => dispatch({ type: 'restoreCard', collectionId: t.col.id, cardId: before.id, rowKey: key, card: before }),
    });
    setOpen(false); setPhase('idle');
    openCamera();
    return true;
  };

  // Back from a scan panel ("back to scanner"): open the camera again.
  useEffect(() => {
    const onReopen = () => { setOpen(true); scan(); };
    addEventListener(REOPEN_CAMERA, onReopen);
    return () => removeEventListener(REOPEN_CAMERA, onReopen);
  });

  const close = () => { setOpen(false); setPhase('idle'); };

  const lookUp = async (texts: string[], fromCamera: boolean) => {
    setPhase('checking'); setMsg('');
    const r = await resolveScan(texts, state.data.collections);
    if (r.name) {
      if (await autoAdd(r.name, r.code)) return;
      setOpen(false); setPhase('idle'); go(scanPath(r.name, r.code)); return;
    }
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
