import { useStore } from '../lib/useStore';
import { go } from '../lib/useHash';
import { money } from '../lib/stats';
import { rowKey } from '../lib/row-identity';
import { CONDITIONS, type CardCondition } from '../lib/types';
import { ygoPrintingId } from '../lib/printings';
import { isLimitedEditionPrinting } from '../lib/limited-edition';
import { printingPriceText, type AllPrintingRow } from '../lib/all-printings';
import { findPrintingHomes, markOwnedActions, markUnownedActions, setLinkForPrinting } from '../lib/printing-homes';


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

  const where = ownedHome ? ownedHome.col.name : homes[0]?.col.name ?? (link ? link.name : 'Special Binder (A-Z)');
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
        <span className={'selected-printing-status ' + (owned ? 'is-owned' : 'is-missing')}>{owned ? '★ Owned' : 'Not owned'}</span>
      </div>
      <div className="selected-printing-own" role="group" aria-label="Ownership of this printing">
        <button type="button" className={'vault-switch-btn' + (owned ? ' active-owned' : '')} aria-pressed={owned} onClick={markOwned}>✓ Owned</button>
        <button type="button" className={'vault-switch-btn' + (!owned ? ' active-missing' : '')} aria-pressed={!owned} onClick={markUnowned}>Not Owned</button>
      </div>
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
      <div className="selected-printing-foot">
        <span className="muted small">{owned ? 'Saved in ' : 'Marks it in '}{where}</span>
        {link && (
          <button type="button" className="btn ghost small selected-printing-open" onClick={() => go(link.path)}>Open {link.name} →</button>
        )}
      </div>
    </section>
  );
}
