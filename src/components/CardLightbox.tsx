import { useEffect } from 'react';
import { createPortal } from 'react-dom';

/** vc51 (Devin: "i want a full screen if I click on a card so I can read it"): full-screen card image of the selected printing/alt art. */
export function CardLightbox({ src, alt, caption, onClose }: { src: string; alt: string; caption?: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return createPortal(
    <div className="card-lightbox" role="dialog" aria-modal="true" aria-label={`${alt} full screen`} onClick={onClose}>
      <button type="button" className="card-lightbox-x" aria-label="Close full screen" onClick={onClose}>✕</button>
      <img src={src} alt={alt} referrerPolicy="no-referrer" onClick={(e) => e.stopPropagation()} />
      {caption && <div className="card-lightbox-caption">{caption}</div>}
    </div>,
    document.body,
  );
}
