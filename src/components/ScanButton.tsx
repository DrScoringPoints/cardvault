import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../lib/useStore';
import { go, useHash } from '../lib/useHash';
import type { Card, Collection } from '../lib/types';
import { cardsFromSetInfo } from '../lib/catalog';
import { applySetGroupPrintings } from '../lib/hydrate-printings';
import { getCardInfo, getCardsInSet, loadCardNames } from '../lib/ygo';
import { getPriceIndex, loadReprintPriceSnapshot, priceIndexNow } from '../lib/tcgcsv';
import { dbGetAll } from '../lib/db';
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
import { codeAliases, dedupeCodeAliases, looksLikeSetCode, looseCodeFromText, MAX_SUGGESTIONS, suggestCardNames, suggestSetCodes } from '../lib/scan-suggest';
import { scanPath } from '../lib/set-code-scan';
import { rowKey } from '../lib/row-identity';

/** Where a scanner open should land. Exported so the LOB-001 -> BLMM-EN001 regression can be tested. */
export function scanOpenTarget(collections: Collection[], code: string, name: string | null): string | null {
  const hit = findTrunkMatch(collections, code, name);
  if (hit) return '/c/' + hit.colId + '?focus=' + encodeURIComponent(hit.rk);
  // A scanned set code whose exact print isn't in his collections: open the card page on that print
  // (the scan panel lists that set code's printings) instead of a reprint of the same card.
  if (name && looksLikeSetCode(code)) return scanPath(name, code.trim().toUpperCase());
  if (name) return '/card/' + encodeURIComponent(name);
  return null;
}

export function findTrunkMatch(collections: Collection[], code: string, name: string | null): { colId: string; rk: string } | null {
  const codeUpper = code.trim().toUpperCase();
  const nameLower = (name ?? '').trim().toLowerCase();
  // 1. Exact set-code match in any collection (prefer sets first). LOB-001 and LOB-EN001 are the same print
  //    written two ways, so either writing matches the stored row.
  if (codeUpper) {
    const aliases = new Set(codeAliases(codeUpper));
    for (const kind of ['set', 'binder', 'custom'] as const) {
      for (const col of collections) {
        if (col.kind !== kind) continue;
        const hit = col.cards.find((c) => aliases.has((c.number || '').toUpperCase()));
        if (hit) return { colId: col.id, rk: rowKey(hit) };
      }
    }
  }
  // 2. Card name match, only when no set code was scanned (a name scan). A scanned set code must never
  //    jump to a different printing of the same card (LOB-001 opening the BLMM-EN001 reprint).
  if (nameLower && !looksLikeSetCode(codeUpper)) {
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

/** vc40: closest-match options offered when a read didn't match exactly. Picking one is always the user's tap. */
interface ScanSuggestions {
  kind: 'code' | 'name';
  read: string;
  options: { value: string; label: string; name: string | null }[];
}

export function ScanButton() {
  const { state, dispatch, dataRef } = useStore();
  const [bridge] = useState<NativeScannerBridge | undefined>(() => (typeof window !== 'undefined' ? window.CardVaultScanner : undefined));
  const [added, setAdded] = useState<AddedUndo | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [nameChoices, setNameChoices] = useState<NameChoices | null>(null);
  const [suggestions, setSuggestions] = useState<ScanSuggestions | null>(null);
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
    setSuggestions(null);
    clearActiveScan();
    bridge?.open(lastCode.current, IGNORE_LAST_MS);
  }, [bridge]);

  const openCardOrSearch = useCallback((code: string, name: string | null, message: string) => {
    setAdded(null);
    setNameChoices(null);
    window.clearTimeout(reopenTimer.current);
    if (name) {
      startActiveScan(code, name, ownedSnapshot(dataRef.current.collections, name));
      go(scanOpenTarget(dataRef.current.collections, code, name)!);
    } else {
      clearActiveScan();
      go(`/search/${encodeURIComponent(code)}`);
    }
    setNote(message);
  }, [dataRef]);

  /** Known printing codes: price snapshot + every collection row. */
  const knownCodes = useCallback(async () => {
    const idx = await getPriceIndex();
    const set = new Set<string>();
    if (idx) for (const k of idx.keys()) set.add(k.toUpperCase());
    for (const col of dataRef.current.collections) for (const c of col.cards) if (c.number) set.add(c.number.toUpperCase());
    return set;
  }, [dataRef]);

  const codeNameOf = useCallback((code: string) => {
    for (const col of dataRef.current.collections) {
      const hit = col.cards.find((c) => (c.number || '').toUpperCase() === code);
      if (hit) return hit.name;
    }
    return null;
  }, [dataRef]);

  /** vc40: card name for a suggested code: his collections first, then card info already cached on the phone (no network). */
  const codeNameLookup = useCallback(async (codes: string[]): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    for (const code of codes) {
      const n = codeNameOf(code);
      if (n) out.set(code, n);
    }
    if (out.size === codes.length) return out;
    try {
      const entries = await dbGetAll<{ at?: number; info?: { name: string; printings?: { setCode?: string; code?: string }[] } | null }>('cards');
      for (const e of entries) {
        const info = e?.info;
        if (!info) continue;
        for (const pr of info.printings ?? []) {
          const c = (pr.setCode ?? pr.code ?? '').toUpperCase();
          if (c && codes.includes(c) && !out.has(c)) out.set(c, info.name);
        }
      }
      if (out.size < codes.length) {
        const lists = await dbGetAll<{ at?: number; cards?: { name: string; printings?: { setCode?: string; code?: string }[] }[] }>('kv');
        for (const l of lists) {
          if (!l || !Array.isArray(l.cards)) continue;
          for (const info of l.cards) {
            for (const pr of info.printings ?? []) {
              const c = (pr.setCode ?? pr.code ?? '').toUpperCase();
              if (c && codes.includes(c) && !out.has(c)) out.set(c, info.name);
            }
          }
        }
      }
    } catch { /* names are optional on suggestions */ }
    return out;
  }, [codeNameOf, dataRef]);

  /** Set from a tapped suggestion: if that code still isn't found, open Search instead of offering options again. */
  const pickedCode = useRef<string | null>(null);
  const pickedOpenOnly = useRef<string | null>(null);

  const offerCodeSuggestions = useCallback(async (read: string) => {
    const known = await knownCodes();
    const inCollections = (code: string) =>
      dataRef.current.collections.some((col) => col.cards.some((c) => (c.number || '').toUpperCase() === code)) ||
      (!/-EN[0-9]/.test(code) && known.has(code));
    const sugg = dedupeCodeAliases(suggestSetCodes(read, known, undefined, MAX_SUGGESTIONS * 3), known, inCollections).slice(0, MAX_SUGGESTIONS);
    const names = await codeNameLookup(sugg.map((x) => x.code));
    for (const x of sugg) x.name = names.get(x.code) ?? null;
    setAdded(null);
    setNameChoices(null);
    clearActiveScan();
    if (!sugg.length) {
      setSuggestions(null);
      setNote('No set code close to "' + read + '" was found. Tap preview to focus and try again.');
      return;
    }
    setSuggestions({ kind: 'code', read, options: sugg.map((x) => ({ value: x.code, label: x.code, name: x.name })) });
    setNote('No exact match for "' + read + '". Did you mean one of these?');
  }, [knownCodes, codeNameOf]);

  const offerNameSuggestions = useCallback(async (text: string, pool: string[]) => {
    const sugg = suggestCardNames(text, pool);
    setAdded(null);
    setNameChoices(null);
    clearActiveScan();
    if (sugg.length) {
      setSuggestions({ kind: 'name', read: text.split(/\r?\n/)[0].trim(), options: sugg.map((x) => ({ value: x.name, label: x.name, name: null })) });
      setNote('No exact match. Closest card names:');
      return;
    }
    // Nothing close by name: maybe a badly read set code (missing dash, O/0...).
    const loose = looseCodeFromText(text);
    if (loose) {
      await offerCodeSuggestions(loose);
      return;
    }
    setSuggestions(null);
    setNote('No set code or card name matched that read, and nothing close was found. Tap preview to focus and try again.');
  }, [offerCodeSuggestions]);

  const pickCodeSuggestion = async (code: string) => {
    const cols = dataRef.current.collections;
    const resolves = async (c: string) => {
      if (findScanCandidates(c, cols, await getPriceIndex()).length) return true;
      try { return (await lookupCandidatesFromCatalog(c, cols)).length > 0; } catch { return false; }
    };
    let chosen = code;
    for (const alias of codeAliases(code)) {
      if (await resolves(alias)) { chosen = alias; break; }
    }
    // A suggestion is only a close guess, so never let picking it auto-add: open the card so he confirms the copy.
    pickedCode.current = chosen.toUpperCase();
    pickedOpenOnly.current = chosen.toUpperCase();
    await handleScanText(chosen);
    pickedOpenOnly.current = null;
  };

  const handleScanText = useCallback(async (rawText: string) => {
    window.clearTimeout(reopenTimer.current);
    setSuggestions(null);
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
      // vc40: no exact or clear name match -> offer the closest card names (or a loosely read set code) to pick from.
      await offerNameSuggestions(trimmed, pool);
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
    // vc58: LOB-EN001 and LOB-001 are the same print written two ways; try the other writing before giving up.
    if (!cands.length) {
      for (const alias of codeAliases(parsed.code)) {
        if (alias.toUpperCase() === parsed.code.toUpperCase()) continue;
        const alt = await lookup(alias);
        if (alt.length) { parsed = { ...parsed, code: alias }; cands = alt; break; }
      }
    }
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
      if (pickedCode.current && pickedCode.current === decision.code.toUpperCase()) {
        pickedCode.current = null;
        openCardOrSearch(decision.code, null, 'No card found for ' + decision.code + ' yet. Search opened.');
        return;
      }
      pickedCode.current = null;
      await offerCodeSuggestions(decision.code);
      return;
    }
    pickedCode.current = null;
    if (decision.kind === 'open') {
      const msg = decision.why === 'fuzzy'
        ? `Read as ${decision.code} (not a clean read), so check it here.`
        : decision.why === 'owned'
          ? `${decision.code} is already in your collection. Change the copy count here if you have another.`
          : `${decision.code} comes in more than one rarity. Pick yours here.`;
      openCardOrSearch(decision.code, decision.name, msg);
      return;
    }

    if (pickedOpenOnly.current && pickedOpenOnly.current === decision.code.toUpperCase()) {
      openCardOrSearch(decision.code, decision.candidate.name, 'Picked ' + decision.code + '. Mark your copy here.');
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
        ...(dest.keepNumber ? { keepNumber: true } : {}),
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
  }, [dataRef, dispatch, openCamera, openCardOrSearch, offerCodeSuggestions, offerNameSuggestions]);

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
      if (note && !added && !suggestions) hideTimer.current = window.setTimeout(() => setNote(null), NOTE_HIDE_MS);
      else if (added) hideTimer.current = window.setTimeout(() => setAdded(null), ADDED_HIDE_MS);
      return () => window.clearTimeout(hideTimer.current);
    }
  }, [note, added, active.active, nameChoices, suggestions]);

  const seenCardRoute = useRef(false);
  useEffect(() => {
    if (!active.active) { seenCardRoute.current = false; return; }
    const path = hash.split('?')[0];
    if (path.startsWith('/card/') || path.startsWith('/search/') || path.startsWith('/c/')) seenCardRoute.current = true;
    else if (seenCardRoute.current) { clearActiveScan(); setNote(null); }
  }, [hash, active.active]);

  const barOpen = Boolean(added || note || active.active || nameChoices || suggestions);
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
      {barOpen && createPortal(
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
            {suggestions && (
              <div className="scan-name-choices scan-suggestions">
                {suggestions.options.map((opt) => (
                  <button
                    key={opt.value}
                    className="btn small"
                    onClick={() => {
                      setSuggestions(null);
                      if (suggestions.kind === 'code') {
                        // The user picked this code: run it through the normal scan flow, trying the
                        // other writing of the same code (LOB-EN001 / LOB-001) if the first finds nothing.
                        void pickCodeSuggestion(opt.value);
                      } else {
                        openCardOrSearch(opt.value, opt.value, 'Opened "' + opt.value + '". Pick the printing you have here.');
                      }
                    }}
                  >
                    {suggestions.kind === 'code' ? (
                      <><span className="mono">{opt.label}</span>{opt.name ? ' · ' + opt.name : ''}</>
                    ) : opt.label}
                  </button>
                ))}
                <button
                  className="btn small ghost"
                  onClick={() => {
                    const q = suggestions.read;
                    setSuggestions(null);
                    clearActiveScan();
                    setNote(null);
                    go('/search/' + encodeURIComponent(q));
                  }}
                >
                  None of these · search
                </button>
              </div>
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
                setSuggestions(null);
                clearActiveScan();
              }}
              aria-label="Close"
            >
              ×
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}