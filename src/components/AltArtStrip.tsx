import type { CardInfo } from '../lib/ygo';
import { artUrl } from '../lib/card-page-view';
import type { ExtendedArtwork } from '../lib/extended-art';
import { extraArtworksFor, replicaReplacement, type ExtraArtwork } from '../lib/blgg-art';
import { ExtArtImg } from './ExtArtImg';

/**
 * vc51: horizontal alt-art thumbnails; tapping one swaps the hero artwork. Only shown when a card has more than one artwork.
 * vc57: each unique Extended Art scan is an additional alternate artwork at the end of the strip (pick = -(k + 1) for extended artwork k).
 */
export function AltArtStrip({ info, showArt, pick, onPick, extended = [], onPickExtended, extra = [], onPickExtra }: {
  info: CardInfo;
  showArt: boolean;
  pick: number;
  onPick: (i: number) => void;
  extended?: readonly ExtendedArtwork[];
  onPickExtended?: (k: number) => void;
  extra?: readonly ExtraArtwork[];
  onPickExtra?: (k: number) => void;
}) {
  const ids = info.imageIds ?? [];
  const extras = extra.length ? extra : extraArtworksFor(info.name);
  const total = ids.length + extended.length + extras.length;
  if (!showArt || total < 2 || (!ids.length && !extended.length)) return null;
  return (
    <div className="alt-art" aria-label="Alternate artwork">
      <div className="alt-art-strip" role="listbox" aria-label="Alt arts">
        <span className="alt-art-badge">{total} Artworks</span>
        {ids.map((id, i) => (
          <button key={id} type="button" role="option" aria-selected={i === pick} className={'alt-art-thumb' + (i === pick ? ' on' : '')} onClick={() => onPick(i)} aria-label={`Artwork ${i + 1} of ${total}`}>
            <ExtArtImg productId={replicaReplacement(id)} small fallback={artUrl(id, true)} alt="" loading="lazy" />
          </button>
        ))}
        {extended.map((a, k) => {
          const idx = -(k + 1);
          return (
            <button key={'ext-' + a.productId} type="button" role="option" aria-selected={pick === idx} className={'alt-art-thumb alt-art-thumb-ext' + (pick === idx ? ' on' : '')} onClick={() => onPickExtended?.(k)} aria-label={`Artwork ${ids.length + k + 1} of ${total}: ${a.code} Extended Art`} title={`${a.code} Extended Art`} data-ext-artwork={a.code}>
              <ExtArtImg productId={a.productId} small fallback={ids.length ? artUrl(ids[0], true) : null} alt="" loading="lazy" />
              <span className="alt-art-ext-badge" aria-hidden="true">EXT</span>
            </button>
          );
        })}
        {extras.map((a, k) => {
          const idx = -(extended.length + k + 1);
          return (
            <button key={'blgg-' + a.productId} type="button" role="option" aria-selected={pick === idx} className={'alt-art-thumb alt-art-thumb-ext' + (pick === idx ? ' on' : '')} onClick={() => onPickExtra?.(k)} aria-label={`Artwork ${ids.length + extended.length + k + 1} of ${total}: ${a.code} Alt Art`} title={`${a.code} Alt Art`} data-blgg-artwork={a.code}>
              <ExtArtImg productId={a.productId} small fallback={ids.length ? artUrl(ids[0], true) : null} alt="" loading="lazy" data-blgg-art={a.productId} />
              <span className="alt-art-ext-badge" aria-hidden="true">ALT</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
