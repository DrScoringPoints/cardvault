import { useState } from 'react';
import { slug } from '../lib/importer';
import { useStore } from '../lib/useStore';
import { go } from '../lib/useHash';

export function NewCollectionModal({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState('');
  const create = () => {
    const n = name.trim();
    if (!n) return;
    let id = slug(n) || 'custom';
    if (state.data.collections.some((c) => c.id === id)) {
      let i = 2; while (state.data.collections.some((c) => c.id === `${id}-${i}`)) i++;
      id = `${id}-${i}`;
    }
    dispatch({ type: 'addCollection', collection: { id, name: n, kind: 'custom', source: 'Custom', origin: 'custom', cards: [], cardsLoaded: true } });
    onClose();
    go(`/c/${id}`);
  };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="New collection" onClick={(e) => e.stopPropagation()} style={{ width: 'min(460px, 100%)' }}>
        <button className="modal-x" onClick={onClose} aria-label="Close">×</button>
        <h2>New collection</h2>
        <p className="muted small">A custom list you add cards to by search. It stays in your browser and in your JSON / GitHub backups.</p>
        <input className="input grow" id="new-col-name" autoFocus placeholder="Collection name" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && create()} />
        <div className="hero-actions" style={{ justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!name.trim()} onClick={create}>Create</button>
        </div>
      </div>
    </div>
  );
}
