import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { extendedArtImageUrl } from '../lib/extended-art';

/**
 * vc57: shows an Extended Art scan inline when productId is set, otherwise the normal fallback image.
 * If the TCGplayer scan cannot load (offline, blocked), it falls back to the normal YGOPRODeck image.
 */
export function ExtArtImg({ productId, small = false, fallback, ...rest }: {
  productId: number | null | undefined;
  small?: boolean;
  fallback: string | null | undefined;
} & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [productId]);
  const ext = productId && !failed ? extendedArtImageUrl(productId, small) : null;
  const src = ext ?? fallback ?? '';
  if (!src) return null;
  return (
    <img
      {...rest}
      src={src}
      referrerPolicy="no-referrer"
      data-ext-art={ext ? productId : undefined}
      onError={(e) => {
        if (ext) setFailed(true);
        rest.onError?.(e);
      }}
    />
  );
}
