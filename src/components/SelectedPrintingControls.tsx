import { useStore } from '../lib/useStore';
import { go } from '../lib/useHash';
import { money } from '../lib/stats';
import { rowKey } from '../lib/row-identity';
import { CONDITIONS, type CardCondition } from '../lib/types';
import { usesSetRarityChoice, ygoPrintingId } from '../lib/printings';
import { isStuckMultiRarity } from '../lib/extra-owned';
import { isLimitedEditionPrinting } from '../lib/limited-edition';
import { printingPriceText, type AllPrintingRow } from '../lib/all-printings';
import { familyOwnedId, findPrintingHomes, markDestinationName, markOwnedActions, markUnownedActions, setLinkForPrinting, trackedSetListing } from '../lib/printing-homes';
import { familyForCollection, formatSetNumber, numberMatchesSpec, numberSuffix } from '../lib/reprint-editions';
import { cardPagePath } from '../lib/card-page-path';
import { foldName } from '../lib/name-search';
import { baseCardName } from '../lib/search-popup';


/**
 * vc55 (Devin: "make sure I can select any set from the card page if I own or dont own"):
 * controls for the printing picked in the All Printings binder, owned or not.
 */
export function SelectedPrintingControls({ name, row }: { name: string; row: AllPrintingRow }) {
  const { state, dispatch } = useStore();
  const cols = state.data.collections;
  const homes = findPrintingHomes(cols, name, row);
  const ownedHome = homes.find((h) => h.owned) ?? null;
  // Live collection state only: the selected tile object keeps the owned flag it had when tapped.
  const owned = !!ownedHome;
  const link = setLinkForPrinting(cols, row.setCode);
  const limited = isLimitedEditionPrinting({ setName: row.setName, setCode: row.setCode, number: row.setCode });
  const d = dispatch as unknown as (a: Record<string, unknown> & { type: string }) => void;

  const markOwned = () => { for (const a of markOwnedActions(cols, name, row)) d(a); };
  const markUnowned = () => { for (const a of markUnownedActions(cols, name, row)) d(a); };
  const target = ownedHome ? { collectionId: ownedHome.col.id, cardId: ownedHome.card.id, rowKey: rowKey(ownedHome.card) } : null;
  const setQty = (qty: number) => {
    if (!ownedHome || !target || qty < 1) return;
    if (ownedHome.extra) d({ type: 'extraRarity', ...target, printingId: ygoPrintingId(row.setCode, row.rarity), op: 'patch', patch: { qty } });
    else d({ type: 'setCardMeta', ...target, qty });
  };
  const setCondition = (condition: CardCondition) => {
    if (!ownedHome || !target) return;
    if (ownedHome.extra) d({ type: 'extraRarity', ...target, printingId: ygoPrintingId(row.setCode, row.rarity), op: 'patch', patch: { condition } });
    else d({ type: 'setCardMeta', ...target, condition });
  };
  const setEdition = (edition: '1st' | 'unl') => {
    if (!ownedHome || !target) return;
    if (ownedHome.extra) d({ type: 'extraRarity', ...target, printingId: ygoPrintingId(row.setCode, row.rarity), op: 'patch', patch: { edition } });
    else d({ type: 'setOwnedEdition', ...target, edition });
  };

  const where = ownedHome ? ownedHome.col.name : homes[0]?.col.name ?? markDestinationName(cols, name, row);
  // vc58: another printing of a card that already lives in a tracked set is optional, never "needed".
  const listedIn = trackedSetListing(cols, name);
  const ownedElsewhere = !!listedIn && listedIn.cards.some((x) => x.owned && foldName(baseCardName(x.name)) === foldName(baseCardName(name)));
  const famHomeEarly = homes.find((h) => familyForCollection(h.col)) ?? null;
  // A classic-set row's other family printing (Original vs 25th) is the same slot, not an "optional" extra.
  // vc64 (Devin, Dec 25): another rarity of the same card in the same set is not an "optional" extra; picking it switches the row to it.
  const sameSetRarity = homes.some((h) => usesSetRarityChoice(h.col) && h.card.number.toUpperCase() === row.setCode.toUpperCase());
  const optional = !owned && !!listedIn && !famHomeEarly && !sameSetRarity;
  // vc58: classic retro sets (LOB, MRD, SRL, PSV, DCR, IOC) pick Original vs 25th Anniversary (vs Magic Ruler) on their row.
  const famHome = homes.find((h) => familyForCollection(h.col)) ?? null;
  const fam = famHome ? familyForCollection(famHome.col) : undefined;
  const famSpec = fam?.printings.find((sp) => numberMatchesSpec(row.setCode, sp)) ?? null;
  const famOwnedId = famHome ? familyOwnedId(famHome.col, famHome.card) : undefined;
  const familyCode = (id: string) => {
    if (!famHome || !fam) return '';
    const pr = (famHome.card.printings ?? []).find((x) => x.id === id);
    if (pr?.number) return pr.number;
    const sp = fam.printings.find((x) => x.id === id);
    const suffix = numberSuffix(famHome.card.number);
    return sp && suffix != null ? formatSetNumber(sp.code, sp.region, suffix) : '';
  };
  const pickFamily = (id: string) => {
    if (!famHome) return;
    const base = { collectionId: famHome.col.id, cardId: famHome.card.id, rowKey: rowKey(famHome.card) };
    // Picking a printing marks the one slot as that printing (the slot stays owned either way).
    d({ type: 'setOwnedPrinting', ...base, printingId: id });
    const code = familyCode(id);
    if (code) go(cardPagePath(name, code, row.rarity));
  };
  const qty = ownedHome?.qty ?? 1;
  const edition = ownedHome?.edition ?? (limited ? 'le' : 'unl');

  return (
    <section className="panel selected-printing" aria-label={'Selected printing ' + row.setCode + ' ' + row.rarity} data-owned={owned ? 'true' : 'false'}>
      <div className="selected-printing-head">
        <span className="mono selected-printing-code">{row.setCode}</span>
        <span className="selected-printing-set">{row.setName}</span>
      </div>
      <div className="selected-printing-meta">
        <span className="selected-printing-rarity">{row.rarity}</span>
        <b className="mono selected-printing-price">{printingPriceText(row.price, money)}</b>
        <span className={'selected-printing-status ' + (owned ? 'is-owned' : 'is-missing')}>{owned ? '★ Owned' : famHome && famHome.card.owned ? 'Slot owned as ' + (fam?.printings.find((sp) => sp.id === famOwnedId)?.label ?? 'another printing') : optional ? 'Not owned · optional' : 'Not owned'}</span>
      </div>
      <div className="selected-printing-own" role="group" aria-label="Ownership of this printing">
        <button type="button" className={'vault-switch-btn' + (owned ? ' active-owned' : '')} aria-pressed={owned} onClick={markOwned}>✓ Owned</button>
        <button type="button" className={'vault-switch-btn' + (!owned ? ' active-missing' : '')} aria-pressed={!owned} onClick={markUnowned}>Not Owned</button>
      </div>
      {!owned && sameSetRarity && homes.some((h) => h.card.owned || (h.card.extraOwned ?? []).some((e) => !e.deleted)) && (
        <div className="selected-printing-keep">
          <button type="button" className="btn ghost small" onClick={() => {
            const h = homes.find((x) => usesSetRarityChoice(x.col) && x.card.number.toUpperCase() === row.setCode.toUpperCase());
            if (!h) return;
            const rec = { id: ygoPrintingId(row.setCode, row.rarity), label: row.setName, number: row.setCode, rarity: row.rarity, price: row.price };
            d({ type: 'setOwnedPrinting', collectionId: h.col.id, cardId: h.card.id, rowKey: rowKey(h.card), printingId: rec.id, printing: rec, keepBoth: true });
          }}>＋ Keep both</button>
        </div>
      )}
      {owned && ownedHome && isStuckMultiRarity(ownedHome.col, ownedHome.card) && (
        <div className="selected-printing-keep">
          <button type="button" className="btn ghost small keep-only-btn" aria-label={'Keep only ' + row.rarity + ' of ' + name} onClick={() => {
            const rec = { id: ygoPrintingId(row.setCode, row.rarity), label: row.setName, number: row.setCode, rarity: row.rarity, price: row.price };
            d({ type: 'setOwnedPrinting', collectionId: ownedHome.col.id, cardId: ownedHome.card.id, rowKey: rowKey(ownedHome.card), printingId: rec.id, printing: rec, addRarity: true });
          }}>Keep only this one</button>
        </div>
      )}
      {ownedHome && (
        <div className="selected-printing-details">
          <span className="selected-printing-qty" role="group" aria-label="Copies">
            <button type="button" className="btn small" onClick={() => setQty(qty - 1)} disabled={qty <= 1} aria-label="Fewer copies">−</button>
            <b className="mono" aria-label={'Copies of ' + row.setCode}>×{qty}</b>
            <button type="button" className="btn small" onClick={() => setQty(qty + 1)} aria-label="More copies">＋</button>
          </span>
          {limited || edition === 'le' ? (
            <span className="chip-print on">Limited Edition</span>
          ) : (
            <span className="vault-edition-pills" role="group" aria-label="Edition">
              <button type="button" className={'chip-print' + (edition === '1st' ? ' on' : '')} aria-pressed={edition === '1st'} onClick={() => setEdition('1st')}>1st Ed</button>
              <button type="button" className={'chip-print' + (edition !== '1st' ? ' on' : '')} aria-pressed={edition !== '1st'} onClick={() => setEdition('unl')}>Unlimited</button>
            </span>
          )}
          <select className="print-select tiny-select" value={ownedHome.card.condition && !ownedHome.extra ? ownedHome.card.condition : 'NM'} aria-label={'Condition of ' + row.setCode}
            onChange={(e) => setCondition(e.target.value as CardCondition)}>
            {CONDITIONS.map((c) => <option key={c} value={c}>{c === 'DMG' ? 'Damaged' : c}</option>)}
          </select>
        </div>
      )}
      {fam && famSpec && famHome && (
        <div className="selected-printing-family" role="group" aria-label={'Printing edition of ' + fam.tileName}>
          <span className="muted small">Printing:</span>
          {fam.printings.map((sp) => {
            const pr = (famHome.card.printings ?? []).find((x) => x.id === sp.id);
            const on = famHome.card.owned && famOwnedId === sp.id;
            return (
              <button key={sp.id} type="button" className={'chip-print family-print' + (on ? ' on' : '') + (sp.id === famSpec.id ? ' is-this' : '')} aria-pressed={on}
                aria-label={sp.label + (pr?.price != null ? ' ' + money(pr.price) : '') + (on ? ' (owned)' : '')}
                onClick={() => pickFamily(sp.id)}>
                {on ? '✓ ' : ''}{sp.label}{pr?.price != null ? ' · ' + money(pr.price) : ''}
              </button>
            );
          })}
        </div>
      )}
      <div className="selected-printing-foot">
        <span className="muted small">{owned ? 'Saved in ' : 'Marks it in '}{where}{optional && listedIn ? ' · optional, ' + listedIn.name + ' already ' + (ownedElsewhere ? 'has' : 'lists') + ' this card' : ''}</span>
        {link && (
          <button type="button" className="btn ghost small selected-printing-open" onClick={() => go(link.path)}>Open {link.name} →</button>
        )}
      </div>
    </section>
  );
}
