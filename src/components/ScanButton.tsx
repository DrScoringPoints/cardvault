import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from '../lib/useStore';
import { go, useHash } from '../lib/useHash';
import type { Card, Collection } from '../lib/types';
import { cardsFromSetInfo } from '../lib/catalog';
import { applySetGroupPrintings } from '../lib/hydrate-printings';
import { getCardInfo, getCardsInSet, loadCardNames } from '../lib/ygo';
import { getPriceIndex, loadReprintPriceSnapshot, priceIndexNow } from '../lib/tcgcsv';
import { mainSetHolding, SPECIAL_BINDER_ID } from '../lib/binder-dedupe';
import {
  correctSetCodePrefix,
  decideScan,
  findScanCandidates,
  notNeededMessage,
  parseScannedSetCode,
  pickScanDestination,
  RecentScanGate,
  type ScanCandidate,
} from '../lib/scan-v13';
import { matchScannedName } from '../lib/scan-name';
import { rowKey } from '../lib/row-identity';

function findTrunkMatch(collections: Collection[], code: string, name: string | null): { colId: string; rk: string } | null {
  const codeUpper = code.trim().toUpperCase();
  const nameLower = (name ?? '').trim().toLowerCase();
  // 1. Exact set-code match in any collection (prefer sets first)
  if (codeUpper) {
    for (const kind of ['set', 'binder', 'custom'] as const) {
      for (const col of collections) {
        if (col.kind !== kind) continue;
        const hit = col.cards.find((c) => c.number.toUpperCase() === codeUpper);
        if (hit) return { colId: col.id, rk: rowKey(hit) };
      }
    }
  }
  // 2. Card name match (prefer sets first)
  if (nameLower) {
    for (const kind of ['set', 'binder', 'custom'] as const) {
      for (const col of collections) {
        if (col.kind !== kind) continue;
        const hit = col.cards.find((c) => c.name.toLowerCase() === nameLower);
        if (hit) return { colId: col.id, rk: rowKey(hit) };
      }
    }
  }
  return null;
}


interface NativeScannerBridge {
  open(ignoreCode: string, ignoreMs: number): void;
}

declare global {
  interface Window {
    CardVaultScanner?: NativeScannerBridge;
    __cardvaultOnScan?: (payload: string) => void;
  }
}

interface ActiveScan {
  active: boolean;
  code: string;
  name: string | null;
  before: Record<string, string>;
}

let activeScan: ActiveScan = { active: false, code: '', name: null, before: {} };
const scanListeners = new Set<() => void>();
const notifyScan = () => { for (const l of scanListeners) l(); };
function startActiveScan(code: string, name: string | null, before: Record<string, string> = {}) {
  activeScan = { active: true, code, name, before };
  notifyScan();
}
function clearActiveScan() {
  if (!activeScan.active) return;
  activeScan = { active: false, code: '', name: null, before: {} };
  notifyScan();
}
const getActiveScan = () => activeScan;
function useActiveScan() {
  return useSyncExternalStore((l) => { scanListeners.add(l); return () => { scanListeners.delete(l); }; }, getActiveScan, getActiveScan);
}

const STAY_KEY = 'cardvault-scan-stay';
function getStayOnCard(): boolean {
  try { return localStorage.getItem(STAY_KEY) === '1'; } catch { return false; }
}

function ownedSnapshot(collections: Collection[], name: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lower = name.toLowerCase();
  for (const col of collections) {
    for (const card of col.cards) {
      if (card.name.toLowerCase() === lower) {
        out[`${col.id}|${card.number}|${card.name}`.toLowerCase()] = `${card.owned ? 1 : 0}|${card.ownedUpdatedAt ?? ''}|${card.ownedPrinting ?? ''}`;
      }
    }
  }
  return out;
}

function newlyMarked(before: Record<string, string>, after: Record<string, string>): boolean {
  for (const [k, v] of Object.entries(after)) {
    if (v.startsWith('1|') && before[k] !== v) return true;
  }
  return false;
}

const AUTO_REOPEN_MS = 1800;
const ADDED_HIDE_MS = 6000;
const NOTE_HIDE_MS = 8000;
const IGNORE_LAST_MS = 6000;
const recentGate = new RecentScanGate(10_000);

async function lookupCandidatesFromCatalog(code: string, collections: Collection[]): Promise<ScanCandidate[]> {
  const prefix = code.toUpperCase().split('-')[0];
  const localSet = collections.find((c) => c.kind === 'set' && (c.setCode ?? '').toUpperCase().split('-')[0] === prefix);
  let setName = localSet?.name;
  if (!setName) {
    const snap = await loadReprintPriceSnapshot();
    setName = snap?.index?.find((g) => (g.abbreviation ?? '').toUpperCase() === prefix)?.name;
  }
  if (!setName) return [];
  const priceIdx = await getPriceIndex();
  const rows = applySetGroupPrintings(
    cardsFromSetInfo(await getCardsInSet(setName), setName, prefix, 'scan').filter(
      (c) => c.number.toUpperCase() === code.toUpperCase(),
    ),
    priceIdx,
    setName,
    { sameCodeRarities: true },
  );
  return findScanCandidates(code, [{ id: 'scan', name: setName, kind: 'set', source: 'scan', cards: rows }], priceIdx);
}

interface AddedUndo {
  collectionId: string;
  rowKey: string;
  prev: Card | null;
  name: string;
  code: string;
  key: string;
}

interface NameChoices {
  names: string[];
  query: string;
}

export function ScanButton() {
  const { state, dispatch, dataRef } = useStore();
  const [bridge] = useState<NativeScannerBridge | undefined>(() => (typeof window !== 'undefined' ? window.CardVaultScanner : undefined));
  const [added, setAdded] = useState<AddedUndo | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [nameChoices, setNameChoices] = useState<NameChoices | null>(null);
  const [stay, setStay] = useState<boolean>(getStayOnCard);
  const active = useActiveScan();
  const reopenTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);
  const lastCode = useRef('');
  const hash = useHash();

  const openCamera = useCallback(() => {
    window.clearTimeout(reopenTimer.current);
    setNote(null);
    setAdded(null);
    setNameChoices(null);
    clearActiveScan();
    bridge?.open(lastCode.current, IGNORE_LAST_MS);
  }, [bridge]);

  const openCardOrSearch = useCallback((code: string, name: string | null, message: string) => {
    setAdded(null);
    setNameChoices(null);
    window.clearTimeout(reopenTimer.current);
    if (name) {
      startActiveScan(code, name, ownedSnapshot(dataRef.current.collections, name));
      const trunkHit = findTrunkMatch(dataRef.current.collections, code, name);
      if (trunkHit) {
        go(`/c/${trunkHit.colId}?focus=${encodeURIComponent(trunkHit.rk)}`);
      } else {
        go(`/card/${encodeURIComponent(name)}`);
      }
    } else {
      clearActiveScan();
      go(`/search/${encodeURIComponent(code)}`);
    }
    setNote(message);
  }, [dataRef]);

  const handleScanText = useCallback(async (rawText: string) => {
    window.clearTimeout(reopenTimer.current);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setAdded(null);
      setNameChoices(null);
      setNote(null);
      return;
    }

    let parsed = parseScannedSetCode(trimmed);

    // 1.0.5.14: If no set code was in the scan box, fall back to card-name scanning.
    if (!parsed) {
      const catalogNames = (await loadCardNames()) ?? [];
      const localNames = dataRef.current.collections.flatMap((c) => c.cards.map((card) => card.name));
      const pool = catalogNames.length ? catalogNames : [...new Set(localNames)];
      const hit = matchScannedName(trimmed, pool);
      setAdded(null);
      if (hit.kind === 'one') {
        setNameChoices(null);
        openCardOrSearch(hit.name, hit.name, `Matched "${hit.name}" by name. Pick the printing you have here.`);
        return;
      }
      if (hit.kind === 'several') {
        clearActiveScan();
        setNameChoices({ names: hit.names, query: hit.query });
        setNote(`Name scan matched ${hit.names.length} cards — pick yours:`);
        return;
      }
      setNameChoices(null);
      setNote('No set code or card name matched that read. Tap preview to focus and try again.');
      return;
    }

    setNameChoices(null);
    const cols = dataRef.current.collections;
    const lookup = async (code: string) => {
      let cands = findScanCandidates(code, cols, await getPriceIndex());
      if (!cands.length) {
        try { cands = await lookupCandidatesFromCatalog(code, cols); } catch { /* ignore network errors */ }
      }
      return cands;
    };

    let cands = await lookup(parsed.code);
    if (!cands.length) {
      const fixed = correctSetCodePrefix(parsed, (c) => Boolean(priceIndexNow()?.has(c)) || findScanCandidates(c, dataRef.current.collections).length > 0);
      if (fixed.code !== parsed.code) {
        const fixedCands = await lookup(fixed.code);
        if (fixedCands.length) {
          parsed = fixed;
          cands = fixedCands;
        }
      }
    }

    lastCode.current = parsed.code;
    const decision = decideScan(parsed, cands, dataRef.current.collections, recentGate, Date.now());
    if (decision.kind === 'duplicate') {
      setAdded(null);
      clearActiveScan();
      setNote(`${decision.code} was just scanned, so it was not added again.`);
      reopenTimer.current = window.setTimeout(() => openCamera(), AUTO_REOPEN_MS);
      return;
    }

    recentGate.mark(decision.key, Date.now());
    recentGate.mark(parsed.code.toUpperCase(), Date.now());

    if (decision.kind === 'not-found') {
      openCardOrSearch(decision.code, null, `No card found for ${decision.code} yet. Search opened.`);
      return;
    }
    if (decision.kind === 'open') {
      const msg = decision.why === 'fuzzy'
        ? `Read as ${decision.code} (not a clean read), so check it here.`
        : decision.why === 'owned'
          ? `${decision.code} is already in your collection. Change the copy count here if you have another.`
          : `${decision.code} comes in more than one rarity. Pick yours here.`;
      openCardOrSearch(decision.code, decision.name, msg);
      return;
    }

    const ts = new Date().toISOString();
    const dest = pickScanDestination(dataRef.current.collections, decision.candidate, ts);
    if (!dest) {
      openCardOrSearch(decision.code, decision.candidate.name, `${decision.code}: mark it here.`);
      return;
    }

    if (dest.collectionId === SPECIAL_BINDER_ID) {
      let catalogPrintings: string[] = [];
      try {
        const info = await getCardInfo(decision.candidate.name);
        catalogPrintings = info?.printings.map((p) => p.setCode) ?? [];
      } catch { /* offline fallback to loaded set rows */ }
      const mainHit = mainSetHolding(dataRef.current.collections, decision.candidate.name, catalogPrintings);
      if (mainHit) {
        openCardOrSearch(decision.code, decision.candidate.name, notNeededMessage(decision.code, decision.candidate.name, mainHit));
        return;
      }
    }

    clearActiveScan();
    const printing = decision.candidate.printing;
    let rk = dest.rowKey;
    if (dest.rowKey && dest.prev) {
      dispatch({
        type: 'setOwnedPrinting',
        collectionId: dest.collectionId,
        cardId: dest.prev.id,
        rowKey: dest.rowKey,
        printingId: printing.id,
        printing,
      });
    } else if (dest.newCard) {
      dispatch({ type: 'addCard', collectionId: dest.collectionId, card: dest.newCard });
      rk = `${dest.newCard.number}|${dest.newCard.name}`.toLowerCase();
    }

    setAdded({
      collectionId: dest.collectionId,
      rowKey: rk ?? '',
      prev: dest.prev,
      name: decision.candidate.name,
      code: printing.number,
      key: decision.key,
    });
    setNote(null);
    // Jump straight to the scanned card inside its trunk grid (opens Vault Card Sheet ready to edit rarity/value).
    go(`/c/${dest.collectionId}?focus=${encodeURIComponent(rk ?? decision.candidate.name)}`);
    if (!getStayOnCard()) {
      reopenTimer.current = window.setTimeout(() => openCamera(), AUTO_REOPEN_MS);
    }
  }, [dataRef, dispatch, openCamera, openCardOrSearch]);

  useEffect(() => {
    if (active.active && active.name && newlyMarked(active.before, ownedSnapshot(state.data.collections, active.name))) {
      if (getStayOnCard()) {
        clearActiveScan();
        setNote(`${active.name} marked. Stay on this card is on.`);
      } else {
        setNote(`${active.name} marked. Back to the scanner…`);
        clearActiveScan();
        reopenTimer.current = window.setTimeout(() => openCamera(), 900);
      }
    }
  }, [state.data, active, openCamera]);

  useEffect(() => {
    window.clearTimeout(hideTimer.current);
    if (!active.active && !nameChoices) {
      if (note && !added) hideTimer.current = window.setTimeout(() => setNote(null), NOTE_HIDE_MS);
      else if (added) hideTimer.current = window.setTimeout(() => setAdded(null), ADDED_HIDE_MS);
      return () => window.clearTimeout(hideTimer.current);
    }
  }, [note, added, active.active, nameChoices]);

  const seenCardRoute = useRef(false);
  useEffect(() => {
    if (!active.active) { seenCardRoute.current = false; return; }
    const path = hash.split('?')[0];
    if (path.startsWith('/card/') || path.startsWith('/search/') || path.startsWith('/c/')) seenCardRoute.current = true;
    else if (seenCardRoute.current) { clearActiveScan(); setNote(null); }
  }, [hash, active.active]);

  const barOpen = Boolean(added || note || active.active || nameChoices);
  useEffect(() => {
    document.body.classList.toggle('scan-bar-open', barOpen);
    return () => document.body.classList.remove('scan-bar-open');
  }, [barOpen]);

  useEffect(() => {
    if (!bridge) return;
    window.__cardvaultOnScan = (payload: string) => {
      try {
        const msg = JSON.parse(payload) as { cancelled?: boolean; text?: string };
        if (msg.cancelled) return;
        void handleScanText(msg.text ?? '');
      } catch { /* ignore malformed payload */ }
    };
    return () => {
      window.__cardvaultOnScan = undefined;
      window.clearTimeout(reopenTimer.current);
    };
  }, [bridge, handleScanText]);

  if (!bridge) return null;

  return (
    <>
      <button className="btn top-scan" onClick={openCamera} aria-label="Scan a card's set code or name">Scan</button>
      {barOpen && (
        <div className="scan-bar" role="status">
          <div className="scan-bar-text">
            {added && (
              <span>
                Added <b>{added.name}</b> <span className="mono">{added.code}</span> (NM ×1)
              </span>
            )}
            {note && <span>{note}</span>}
            {!added && !note && active.active && (
              <span>
                Scanned <span className="mono">{active.code}</span>
              </span>
            )}
            {nameChoices && (
              <div className="scan-name-choices">
                {nameChoices.names.map((name) => (
                  <button
                    key={name}
                    className="btn small"
                    onClick={() => openCardOrSearch(name, name, `Opened "${name}". Pick the printing you have here.`)}
                  >
                    {name}
                  </button>
                ))}
                <button
                  className="btn small ghost"
                  onClick={() => {
                    const q = nameChoices.query;
                    setNameChoices(null);
                    clearActiveScan();
                    setNote(null);
                    go(`/search/${encodeURIComponent(q)}`);
                  }}
                >
                  Open search
                </button>
              </div>
            )}
          </div>
          <div className="scan-bar-actions">
            {added && (
              <button
                className="btn small"
                onClick={() => {
                  window.clearTimeout(reopenTimer.current);
                  dispatch({ type: 'undoScan', collectionId: added.collectionId, rowKey: added.rowKey, prev: added.prev });
                  recentGate.forget(added.key);
                  setAdded(null);
                  setNote(`Took ${added.name} back off.`);
                  openCamera();
                }}
              >
                Undo
              </button>
            )}
            {(active.active || (!added && note)) && (
              <button className="btn small primary" onClick={openCamera}>Back to scanner</button>
            )}
            <label className="small scan-stay">
              <input
                type="checkbox"
                checked={stay}
                onChange={(e) => {
                  setStay(e.target.checked);
                  try { localStorage.setItem(STAY_KEY, e.target.checked ? '1' : '0'); } catch { /* ignore */ }
                  if (e.target.checked) window.clearTimeout(reopenTimer.current);
                }}
              />
              Stay on this card
            </label>
            <button
              className="btn ghost small"
              onClick={() => {
                window.clearTimeout(reopenTimer.current);
                setAdded(null);
                setNote(null);
                setNameChoices(null);
                clearActiveScan();
              }}
              aria-label="Close"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </>
  );
}
