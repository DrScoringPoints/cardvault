import type { CardInfo } from '../lib/ygo';
import { artUrl } from '../lib/card-page-view';

/** vc51: horizontal alt-art thumbnails; tapping one swaps the hero artwork. Only shown when a card has more than one artwork. */
export function AltArtStrip({ info, showArt, pick, onPick }: { info: CardInfo; showArt: boolean; pick: number; onPick: (i: number) => void }) {
  const ids = info.imageIds ?? [];
  if (!showArt || ids.length < 2) return null;
  return (
    <div className="alt-art" aria-label="Alternate artwork">
      <div className="alt-art-strip" role="listbox" aria-label="Alt arts">
        <span className="alt-art-badge">{ids.length} Artworks</span>
        {ids.map((id, i) => (
          <button key={id} type="button" role="option" aria-selected={i === pick} className={'alt-art-thumb' + (i === pick ? ' on' : '')} onClick={() => onPick(i)} aria-label={`Artwork ${i + 1} of ${ids.length}`}>
            <img src={artUrl(id, true)} alt="" loading="lazy" referrerPolicy="no-referrer" />
          </button>
        ))}
      </div>
    </div>
  );
}
