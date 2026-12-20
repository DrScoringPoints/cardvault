import type { CardInfo } from '../lib/ygo';
import { artUrl } from '../lib/card-page-view';
import type { ExtendedArtwork } from '../lib/extended-art';

/**
 * vc51: horizontal alt-art thumbnails; tapping one swaps the hero artwork. Only shown when a card has more than one artwork.
 * vc57: each unique Extended Art scan is an additional alternate artwork at the end of the strip (pick = -(k + 1) for extended artwork k).
 */
export function AltArtStrip({ info, showArt, pick, onPick, extended = [], onPickExtended }: {
  info: CardInfo;
  showArt: boolean;
  pick: number;
  onPick: (i: number) => void;
  extended?: readonly ExtendedArtwork[];
  onPickExtended?: (k: number) => void;
}) {
  const ids = info.imageIds ?? [];
  const total = ids.length + extended.length;
  if (!showArt || total < 2 || (!ids.length && !extended.length)) return null;
  return (
    <div className="alt-art" aria-label="Alternate artwork">
      <div className="alt-art-strip" role="listbox" aria-label="Alt arts">
        <span className="alt-art-badge">{total} Artworks</span>
        {ids.map((id, i) => (
          <button key={id} type="button" role="option" aria-selected={i === pick} className={'alt-art-thumb' + (i === pick ? ' on' : '')} onClick={() => onPick(i)} aria-label={`Artwork ${i + 1} of ${total}`}>
            <img src={artUrl(id, true)} alt="" loading="lazy" referrerPolicy="no-referrer" />
          </button>
        ))}
        {extended.map((a, k) => {
          const idx = -(k + 1);
          return (
            <button key={'ext-' + a.productId} type="button" role="option" aria-selected={pick === idx} className={'alt-art-thumb alt-art-thumb-ext' + (pick === idx ? ' on' : '')} onClick={() => onPickExtended?.(k)} aria-label={`Artwork ${ids.length + k + 1} of ${total}: ${a.code} Extended Art`} title={`${a.code} Extended Art`} data-ext-artwork={a.code}>
              <img src={a.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" data-ext-art={a.productId} />
              <span className="alt-art-ext-badge" aria-hidden="true">EXT</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
