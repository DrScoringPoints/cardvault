import { useEffect, useState } from 'react';
import { ExtArtImg } from './ExtArtImg';
import { extendedArtProductForRow } from '../lib/extended-art';
import { replicaReplacement, officialCardName } from '../lib/blgg-art';
import { getCachedCardId, resolveCardArtId } from '../lib/card-art';
import { ygoSmallImageUrl } from '../lib/vault-icons';
import type { Card } from '../lib/types';

export interface PendingPersonalRemove { collectionId: string; card: Card }

const EVENT = 'cardvault-personal-remove';

/** Ask before an owned Personal Binder card is unmarked: Remove deletes the slot, Keep leaves it. */
export function askPersonalRemove(p: PendingPersonalRemove) {
  window.dispatchEvent(new CustomEvent<PendingPersonalRemove>(EVENT, { detail: p }));
}

export function PersonalRemoveConfirm({ onRemove }: { onRemove: (p: PendingPersonalRemove) => void }) {
  const [pending, setPending] = useState<PendingPersonalRemove | null>(null);
  const [artId, setArtId] = useState<number | null>(null);
  useEffect(() => {
    const onAsk = (e: Event) => setPending((e as CustomEvent<PendingPersonalRemove>).detail);
    window.addEventListener(EVENT, onAsk);
    return () => window.removeEventListener(EVENT, onAsk);
  }, []);
  const name = pending?.card.name ?? '';
  useEffect(() => {
    if (!name) { setArtId(null); return; }
    const cached = getCachedCardId(name);
    setArtId(cached ?? null);
    if (cached) return;
    let dead = false;
    resolveCardArtId(name).then((id) => { if (!dead && id) setArtId(id); }).catch(() => undefined);
    return () => { dead = true; };
  }, [name]);
  if (!pending) return null;
  const card = pending.card;
  return (
    <div className="modal-back pb-remove-back" role="dialog" aria-modal="true" aria-label="Remove from binder?">
      <div className="modal pb-remove">
        <div className="pb-remove-art">
          <ExtArtImg
            productId={extendedArtProductForRow(card) ?? replicaReplacement(artId ?? undefined)}
            small
            fallback={artId ? ygoSmallImageUrl(artId) : null}
            alt={officialCardName(card.name)}
            className="pb-remove-img"
          />
        </div>
        <div className="pb-remove-name">{officialCardName(card.name)}</div>
        <div className="pb-remove-q">Remove from binder?</div>
        <div className="pb-remove-actions">
          <button type="button" className="btn pb-remove-yes" onClick={() => { onRemove(pending); setPending(null); }}>Remove from binder</button>
          <button type="button" className="btn pb-remove-keep" autoFocus onClick={() => setPending(null)}>Keep</button>
        </div>
      </div>
    </div>
  );
}
