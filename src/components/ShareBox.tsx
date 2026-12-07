import { useState } from 'react';
import { shareText } from '../lib/share';

/** "Share / copy" button; shows the text in a box to copy by hand if neither works. */
export function ShareButton({ title, text, label = 'Share want list', disabled }: { title: string; text: () => string; label?: string; disabled?: boolean }) {
  const [msg, setMsg] = useState('');
  const [manual, setManual] = useState('');
  return (
    <>
      <button className="btn" disabled={disabled} onClick={async () => {
        const t = text();
        const r = await shareText(title, t);
        if (r === 'copied') setMsg('Copied to clipboard');
        else if (r === 'failed') setManual(t);
        else setMsg('');
      }}>{label}</button>
      {msg && <span className="muted small" role="status">{msg}</span>}
      {manual && (
        <div className="share-box">
          <textarea className="input" readOnly rows={8} value={manual} onFocus={(e) => e.target.select()} aria-label="Text to copy" />
          <button className="btn ghost small" onClick={() => setManual('')}>Close</button>
        </div>
      )}
    </>
  );
}
