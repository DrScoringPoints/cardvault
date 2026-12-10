import { rowKey } from '../lib/row-identity';
import { useStore } from '../lib/useStore';
import { CONDITIONS, type Card, type CardCondition, type Collection } from '../lib/types';
import { extraAsCard, extraPrinting, liveExtras } from '../lib/extra-owned';
import { canonicalRarity } from '../lib/rarity';
import { ownedEditionOf } from '../lib/printings';
import { isLimitedEditionPrinting } from '../lib/limited-edition';
import { money } from '../lib/stats';
import { shortDate } from '../lib/format';
import { Rarity } from './ui';

function localDateInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** One block per other owned rarity of this row's set code, each with its own edition, condition, copies, paid and date (the same controls as the row). */
export function ExtraOwnedList({ col, card }: { col: Collection; card: Card }) {
  const { dispatch } = useStore();
  const extras = liveExtras(card);
  if (!extras.length) return null;
  return (
    <div className="extra-owned-list">
      {extras.map((e) => {
        const view = extraAsCard(card, e);
        const listed = extraPrinting(card, e)?.rarity;
        const rarity = listed || canonicalRarity(card.number, e.ownedPrinting.split('|').slice(1).join('|'));
        const patch = (p: { condition?: CardCondition; qty?: number; paid?: number | null; edition?: '1st' | 'unl' | 'le'; addedAt?: string }) =>
          dispatch({ type: 'extraRarity', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), printingId: e.ownedPrinting, op: 'patch', patch: p });
        const limited = isLimitedEditionPrinting({ setName: view.set, setCode: view.number, number: view.number });
        return (
          <div key={e.ownedPrinting} className="extra-owned">
            <label className="check-label">
              <button className="check on" aria-pressed aria-label={`Unmark ${rarity} of ${card.name}`}
                onClick={() => dispatch({ type: 'extraRarity', collectionId: col.id, cardId: card.id, rowKey: rowKey(card), printingId: e.ownedPrinting, op: 'remove' })}>✓</button>
              <Rarity r={rarity} />
              {limited || ownedEditionOf(view) === 'le' ? <span className="chip-print on">Limited Edition</span> : (
                <button type="button" className={`chip-print ${ownedEditionOf(view) === '1st' ? 'on' : ''}`} aria-pressed={ownedEditionOf(view) === '1st'}
                  onClick={() => patch({ edition: ownedEditionOf(view) === '1st' ? 'unl' : '1st' })}>1st Ed</button>
              )}
            </label>
            <div className="owned-detail">
              <span className="printing-chips owned-meta">
                <select className="print-select tiny-select" value={e.condition ?? 'NM'} aria-label={`Condition of ${rarity} ${card.name}`}
                  onChange={(ev) => patch({ condition: ev.target.value as CardCondition })}>
                  {CONDITIONS.map((c) => <option key={c} value={c}>{c === 'DMG' ? 'Damaged' : c}</option>)}
                </select>
                <select className="print-select tiny-select" value={e.qty ?? 1} aria-label={`Copies of ${rarity} ${card.name}`}
                  onChange={(ev) => patch({ qty: Number(ev.target.value) })}>
                  {Array.from({ length: Math.max(10, e.qty ?? 1) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>×{n}</option>)}
                </select>
              </span>
              <label className="small">Paid $<input className="input tiny" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={e.paid ?? ''} placeholder="optional" aria-label={`Price paid per copy for ${rarity} ${card.name}`}
                onBlur={(ev) => { const v = ev.target.value.trim(); const n = v === '' ? null : parseFloat(v); if ((n ?? null) !== (e.paid ?? null) && (n == null || n >= 0)) patch({ paid: n }); }} /></label>
              <span className="muted small">basis {money(e.basis)}{e.paid == null ? ' (market when added)' : ''}</span>
              <span className="small">{e.addedAt ? `Added ${shortDate(e.addedAt)}` : 'Added date not set yet'}</span>
              <label className="small">Edit date <input className="input tiny" type="date" aria-label={`Date added for ${rarity} ${card.name}`} defaultValue={e.addedAt ? localDateInput(e.addedAt) : ''} key={e.addedAt ?? ''}
                onChange={(ev) => { const v = ev.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) patch({ addedAt: new Date(`${v}T12:00:00`).toISOString() }); }} /></label>
            </div>
          </div>
        );
      })}
    </div>
  );
}
