import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/useStore';
import { go, useHash } from '../lib/useHash';
import { getPriceIndex, loadReprintPriceSnapshot } from '../lib/tcgcsv';
import { getCardsInSet } from '../lib/ygo';
import { cardsFromSetInfo } from '../lib/catalog';
import { applySetGroupPrintings } from '../lib/hydrate-printings';
import { localCandidates, parseScanText, planScan, ScanGuard, scanTarget, type ScanCandidate, type ScanPlan } from '../lib/scan';
import { endScanSession, ownedSignature, pickedSince, startScanSession, STAY_KEY, stayOnCard, useScanSession } from '../lib/scan-session';
import type { Card, Collection } from '../lib/types';

/** Native camera bridge (Android only): MainActivity adds window.CardVaultScanner. */
interface ScannerBridge { open(ignoreCode: string, ignoreMs: number): void }
declare global {
  interface Window { CardVaultScanner?: ScannerBridge; __cardvaultOnScan?: (json: string) => void }
}

const RETURN_MS = 1800;
const ADD_BAR_MS = 6000;
const NOTE_MS = 8000;
const NATIVE_IGNORE_MS = 6000;
const guard = new ScanGuard(10_000);

async function networkCandidates(code: string, collections: Collection[]): Promise<ScanCandidate[]> {
  const prefix = code.toUpperCase().split('-')[0];
  const fromCol = collections.find((c) => c.kind === 'set' && (c.setCode ?? '').toUpperCase().split('-')[0] === prefix);
  let setName = fromCol?.name;
  if (!setName) setName = (await loadReprintPriceSnapshot())?.index?.find((g) => (g.abbreviation ?? '').toUpperCase() === prefix)?.name;
  if (!setName) return [];
  const rows = cardsFromSetInfo(await getCardsInSet(setName), setName, prefix, 'scan').filter((c) => c.number.toUpperCase() === code.toUpperCase());
  const priced = applySetGroupPrintings(rows, await getPriceIndex(), setName, { sameCodeRarities: true });
  return localCandidates(code, [{ id: 'scan', name: setName, kind: 'set', source: 'scan', cards: priced }], await getPriceIndex());
}

interface Added { collectionId: string; rowKey: string; prev: Card | null; name: string; code: string; key: string }

/** Scan button + compact result bar. Renders nothing outside the Android app. */
export function ScanFlow() {
  const { state, dispatch, dataRef } = useStore();
  const [bridge] = useState(() => (typeof window !== 'undefined' ? window.CardVaultScanner : undefined));
  const [added, setAdded] = useState<Added | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [stay, setStay] = useState(stayOnCard);
  const session = useScanSession();
  const timer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);
  const lastCode = useRef('');
  const hash = useHash();

  const openCamera = useCallback(() => {
    window.clearTimeout(timer.current);
    setMsg(null);
    setAdded(null);
    endScanSession();
    bridge?.open(lastCode.current, NATIVE_IGNORE_MS);
  }, [bridge]);

  /** A scan that ends on a card page: keep the bar (with Back to scanner) and start the pick session. */
  const openCardForScan = useCallback((code: string, name: string | null, text: string) => {
    setAdded(null); // the previous add's Undo must not stay next to a new note
    window.clearTimeout(timer.current);
    if (name) {
      startScanSession(code, name, ownedSignature(dataRef.current.collections, name));
      go(`/card/${encodeURIComponent(name)}`);
    } else {
      endScanSession();
      go(`/search/${encodeURIComponent(code)}`);
    }
    setMsg(text);
  }, [dataRef]);

  const handle = useCallback(async (read: ReturnType<typeof parseScanText>, rawText: string) => {
    window.clearTimeout(timer.current);
    if (!read) {
      setAdded(null);
      setMsg(rawText.trim() ? 'No set code in that read. Try again with the code in the box.' : null);
      return;
    }
    lastCode.current = read.code;
    const cols = dataRef.current.collections;
    let cands = localCandidates(read.code, cols, await getPriceIndex());
    if (!cands.length) { try { cands = await networkCandidates(read.code, cols); } catch { /* offline: open search below */ } }
    const plan: ScanPlan = planScan(read, cands, dataRef.current.collections, guard, Date.now());
    if (plan.kind === 'duplicate') {
      setAdded(null);
      endScanSession();
      setMsg(`${plan.code} was just scanned, so it was not added again.`);
      // Back to the camera by itself, like after an add.
      timer.current = window.setTimeout(() => openCamera(), RETURN_MS);
      return;
    }
    guard.mark(plan.key, Date.now());
    guard.mark(read.code.toUpperCase(), Date.now());
    if (plan.kind === 'not-found') {
      openCardForScan(plan.code, null, `No card found for ${plan.code} yet. Search opened.`);
      return;
    }
    if (plan.kind === 'open') {
      const why = plan.why === 'fuzzy' ? `Read as ${plan.code} (not a clean read), so check it here.` : plan.why === 'owned' ? `${plan.code} is already in your collection. Change the copy count here if you have another.` : `${plan.code} comes in more than one rarity. Pick yours here.`;
      openCardForScan(plan.code, plan.name, why);
      return;
    }
    const ts = new Date().toISOString();
    const target = scanTarget(dataRef.current.collections, plan.candidate, ts);
    if (!target) { openCardForScan(plan.code, plan.candidate.name, `${plan.code}: mark it here.`); return; }
    endScanSession();
    const p = plan.candidate.printing;
    let rowKeyNow = target.rowKey;
    if (target.rowKey && target.prev) {
      dispatch({ type: 'setOwnedPrinting', collectionId: target.collectionId, cardId: target.prev.id, rowKey: target.rowKey, printingId: p.id, printing: p });
    } else if (target.newCard) {
      dispatch({ type: 'addCard', collectionId: target.collectionId, card: target.newCard });
      rowKeyNow = `${target.newCard.number}|${target.newCard.name}`.toLowerCase();
    }
    setAdded({ collectionId: target.collectionId, rowKey: rowKeyNow!, prev: target.prev, name: plan.candidate.name, code: p.number, key: plan.key });
    setMsg(null);
    if (stayOnCard()) go(`/card/${encodeURIComponent(plan.candidate.name)}`);
    else timer.current = window.setTimeout(() => openCamera(), RETURN_MS);
  }, [dataRef, dispatch, openCamera, openCardForScan]);

  // Scan session on a card page: a rarity pick ("I have this") or an owned tick goes back to the camera,
  // unless "Stay on this card" is checked.
  useEffect(() => {
    if (!session.active || !session.name) return;
    if (!pickedSince(session.before, ownedSignature(state.data.collections, session.name))) return;
    if (stayOnCard()) {
      endScanSession();
      setMsg(`${session.name} marked. Stay on this card is on.`);
      return;
    }
    setMsg(`${session.name} marked. Back to the scanner…`);
    endScanSession(); // once per pick: later store updates (prices loading) must not queue more camera opens
    timer.current = window.setTimeout(() => openCamera(), 900);
  }, [state.data, session, openCamera]);

  // Notes and the add bar go away by themselves (the add bar only once the camera is back or Stay is on).
  useEffect(() => {
    window.clearTimeout(hideTimer.current);
    if (session.active) return;
    if (msg && !added) hideTimer.current = window.setTimeout(() => setMsg(null), NOTE_MS);
    else if (added) hideTimer.current = window.setTimeout(() => setAdded(null), ADD_BAR_MS);
    return () => window.clearTimeout(hideTimer.current);
  }, [msg, added, session.active]);

  // Leaving the card page ends the session (the bar's note goes with it). The hash updates a moment after the
  // scan navigates, so only a move away from a card/search page the session had reached counts.
  const reached = useRef(false);
  useEffect(() => {
    if (!session.active) { reached.current = false; return; }
    const path = hash.split('?')[0];
    if (path.startsWith('/card/') || path.startsWith('/search/')) { reached.current = true; return; }
    if (reached.current) { endScanSession(); setMsg(null); }
  }, [hash, session.active]);

  // Room under the page while the bar is up, so it never covers the last rows.
  const barOpen = !!(added || msg || session.active);
  useEffect(() => {
    document.body.classList.toggle('scan-bar-open', barOpen);
    return () => document.body.classList.remove('scan-bar-open');
  }, [barOpen]);

  useEffect(() => {
    if (!bridge) return;
    window.__cardvaultOnScan = (json: string) => {
      try {
        const r = JSON.parse(json) as { cancelled?: boolean; text?: string };
        if (r.cancelled) return;
        void handle(parseScanText(r.text ?? ''), r.text ?? '');
      } catch { /* ignore a bad message */ }
    };
    return () => { window.__cardvaultOnScan = undefined; window.clearTimeout(timer.current); };
  }, [bridge, handle]);

  if (!bridge) return null;
  const undo = () => {
    if (!added) return;
    window.clearTimeout(timer.current);
    dispatch({ type: 'undoScan', collectionId: added.collectionId, rowKey: added.rowKey, prev: added.prev });
    guard.forget(added.key);
    setAdded(null);
    setMsg(`Took ${added.name} back off.`);
    openCamera();
  };
  return (
    <>
      <button className="btn top-scan" onClick={openCamera} aria-label="Scan a card's set code">Scan</button>
      {barOpen && (
        <div className="scan-bar" role="status">
          <div className="scan-bar-text">
            {added && <span>Added <b>{added.name}</b> <span className="mono">{added.code}</span> (NM ×1)</span>}
            {msg && <span>{msg}</span>}
            {!added && !msg && session.active && <span>Scanned <span className="mono">{session.code}</span></span>}
          </div>
          <div className="scan-bar-actions">
            {added && <button className="btn small" onClick={undo}>Undo</button>}
            {(session.active || (!added && msg)) && <button className="btn small primary" onClick={openCamera}>Back to scanner</button>}
            <label className="small scan-stay">
              <input type="checkbox" checked={stay} onChange={(e) => { setStay(e.target.checked); try { localStorage.setItem(STAY_KEY, e.target.checked ? '1' : '0'); } catch { /* ignore */ } if (e.target.checked) window.clearTimeout(timer.current); }} />
              Stay on this card
            </label>
            <button className="btn ghost small" onClick={() => { window.clearTimeout(timer.current); setAdded(null); setMsg(null); endScanSession(); }} aria-label="Close">×</button>
          </div>
        </div>
      )}
    </>
  );
}
