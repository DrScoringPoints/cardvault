import { describe, expect, it } from 'vitest';
import geo from '../src/data/phoenix-geo.json';
import { CITY_LABELS, MAP_H, MAP_W, METRO_SHOPS, directionsUrl, project } from '../src/data/phoenix-shops';

describe('Phoenix Metro TCG Shop Map data', () => {
  it('has 12-21 real shops with unique ids', () => {
    expect(METRO_SHOPS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(METRO_SHOPS.map((s) => s.id)).size).toBe(METRO_SHOPS.length);
  });

  it("includes Devin's three regular shops with their exact storefront URLs", () => {
    const byId = Object.fromEntries(METRO_SHOPS.map((s) => [s.id, s]));
    expect(byId['play-or-draw-avondale'].tcgplayer).toBe('https://playordraw.tcgplayerpro.com/');
    expect(byId['play-or-draw-surprise'].tcgplayer).toBe('https://playordrawsurprise.tcgplayerpro.com/');
    expect(byId['next-level-gaming'].tcgplayer).toBe('https://btdgamingtcg.tcgplayerpro.com/groups/yugioh');
  });

  it('keeps every shop inside the Anthem–Buckeye–Apache Junction–San Tan Valley box and on the map', () => {
    for (const s of METRO_SHOPS) {
      expect(s.lat).toBeGreaterThan(33.10); expect(s.lat).toBeLessThan(33.93);
      expect(s.lng).toBeGreaterThan(-112.70); expect(s.lng).toBeLessThan(-111.45);
      const p = project(s.lat, s.lng);
      expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(MAP_W);
      expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(MAP_H);
      expect(s.address).toMatch(/AZ \d{5}$/);
    }
    for (const c of ['ANTHEM', 'BUCKEYE', 'APACHE JUNCTION', 'SAN TAN VALLEY']) expect(CITY_LABELS.some((l) => l.name.toUpperCase() === c)).toBe(true);
  });

  it('uses only https links and builds Google Maps directions links', () => {
    for (const s of METRO_SHOPS) {
      if (s.website) expect(s.website).toMatch(/^https:\/\//);
      if (s.tcgplayer) expect(s.tcgplayer).toMatch(/^https:\/\//);
      expect(directionsUrl(s)).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
    }
  });

  it('ships baked offline geometry for every major Valley freeway and loop', () => {
    const fw = (geo as { freeways: Record<string, string>; freewaysMinor: Record<string, string> });
    for (const k of ['101', '202', '303', '10', '17', '60', '51', '24']) expect(fw.freeways[k]?.length ?? 0).toBeGreaterThan(100);
    for (const k of ['143', '87', '74', '85']) expect(fw.freewaysMinor[k]?.length ?? 0).toBeGreaterThan(100);
    expect((geo as { preserves: unknown[] }).preserves.length).toBeGreaterThan(10);
  });
});
