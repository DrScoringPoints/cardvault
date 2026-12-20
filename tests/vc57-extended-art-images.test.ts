import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs module shared with the refresh script
import { buildExtendedArtMap } from '../scripts/extended-art-map.mjs';
import {
  extendedArtImageUrl,
  extendedArtPrintingCount,
  extendedArtProductFor,
  extendedArtProductForRow,
  extendedArtworkForPrinting,
  extendedArtworksFor,
} from '../src/lib/extended-art';

const map = JSON.parse(readFileSync('src/data/extended-art-images.json', 'utf8')) as { images: Record<string, number>; arts: Array<{ code: string; name: string; productId: number }> };

describe('vc57 Extended Art scans', () => {
  it('maps every Extended Art product from tcgcsv (102 printings, 63 unique scans)', () => {
    expect(extendedArtPrintingCount()).toBe(102);
    expect(map.arts.length).toBe(63);
  });

  it('resolves split rows (Ultra Rare (Extended Art)) and unsplit rows that are extended-only', () => {
    expect(extendedArtProductFor('MAMS-EN007', 'Ultra Rare (Extended Art)')).toBe(731494);
    expect(extendedArtProductFor('mams-en007', 'Ultra  Rare (Extended Art)')).toBe(731494);
    expect(extendedArtProductFor('MAMS-EN007', 'Ultra Rare')).toBeNull();
    expect(extendedArtProductFor('MAMO-EN001', 'Ultra Rare (Extended Art)')).toBe(714702);
    expect(extendedArtProductFor('MAMO-EN001', 'Starlight Rare')).toBe(714655);
    expect(extendedArtProductFor('MAMS-EN120', 'Ultra Rare')).toBe(731724);
    expect(extendedArtProductFor('LOB-EN001', 'Ultra Rare')).toBeNull();
  });

  it('builds crisp TCGplayer CDN URLs', () => {
    expect(extendedArtImageUrl(731494)).toBe('https://tcgplayer-cdn.tcgplayer.com/product/731494_400w.jpg');
    expect(extendedArtImageUrl(731494, true)).toBe('https://tcgplayer-cdn.tcgplayer.com/product/731494_200w.jpg');
  });

  it('collection rows named "<card> (extended art)" with plain rarity show the extended scan', () => {
    expect(extendedArtProductForRow({ name: 'Crimson Dragon Quetzalcoatl (extended art)', number: 'MAMS-EN007', rarity: 'Ultra Rare', ownedPrinting: 'MAMS-EN007|ultra rare (extended art)' })).toBe(731494);
    expect(extendedArtProductForRow({ name: 'Toon Dark Magician Girl (extended art)', number: 'MAMS-EN121', rarity: 'Ultra Rare' })).toBe(731726);
    expect(extendedArtProductForRow({ name: 'Crimson Dragon Quetzalcoatl', number: 'MAMS-EN007', rarity: 'Ultra Rare' })).toBeNull();
    expect(extendedArtProductForRow({ name: 'Crimson Dragon Quetzalcoatl', number: 'MAMS-EN007', rarity: 'Ultra Rare (Extended Art)' })).toBe(731494);
  });

  it('counts each unique Extended Art scan as an additional alternate artwork', () => {
    const q = extendedArtworksFor([
      { setCode: 'MAMS-EN007', rarity: 'Ultra Rare' },
      { setCode: 'MAMS-EN007', rarity: 'Ultra Rare (Extended Art)' },
      { setCode: 'MAMS-EN007', rarity: 'Starlight Rare' },
    ], 'Crimson Dragon Quetzalcoatl');
    expect(q.length).toBe(1);
    expect(q[0].productId).toBe(731494);
    expect(extendedArtworkForPrinting(q, 'MAMS-EN007', 'Ultra Rare (Extended Art)')?.productId).toBe(731494);
    expect(extendedArtworkForPrinting(q, 'MAMS-EN007', 'Ultra Rare')).toBeNull();

    const dm = extendedArtworksFor([
      { setCode: 'MAMO-EN001', rarity: 'Ultra Rare (Extended Art)' },
      { setCode: 'MAMO-EN001', rarity: 'Starlight Rare' },
      { setCode: 'MAMO-EN001', rarity: 'Ultra Rare' },
    ], "Dark Magician, the Pharaoh's Servant");
    expect(dm.length).toBe(1); // Ultra + Starlight extended share one scan
    expect(dm[0].productId).toBe(714702); // the non-foil Ultra Rare scan
  });

  it('builder keys art variants the same way the price snapshot splits them', () => {
    const prod = (productId: number, name: string, Number: string, Rarity: string) => ({ productId, name, extendedData: [{ name: 'Number', value: Number }, { name: 'Rarity', value: Rarity }] });
    const out = buildExtendedArtMap([{ groupId: 1, abbreviation: 'X', products: [
      prod(1, 'Card A', 'XXXX-EN001', 'Ultra Rare'),
      prod(2, 'Card A (Extended Art)', 'XXXX-EN001', 'Ultra Rare'),
      prod(3, 'Card B (Extended Art)', 'XXXX-EN002', 'Ultra Rare'),
      prod(4, 'Card B (Starlight Rare) (Extended Art)', 'XXXX-EN002', 'Starlight Rare'),
    ] }]);
    expect(out.images).toEqual({ 'XXXX-001|ultra rare (extended art)': 2, 'XXXX-002|starlight rare': 4, 'XXXX-002|ultra rare': 3 });
    expect(out.arts.map((a: { productId: number }) => a.productId)).toEqual([2, 3]);
  });
});
