/**
 * Phoenix Metro TCG Shop Map data (Shop Hunt). Every shop below was checked on Dec 19 2026:
 * address from the shop's own site (or an official store locator / directory listing where noted),
 * coordinates from OpenStreetMap/Nominatim, and each website / TCGplayer link loaded over HTTPS.
 */
export type MetroArea = 'West Valley' | 'North Valley' | 'Central Phoenix' | 'East Valley' | 'Far East';

export interface MetroShop {
  id: string;
  name: string;
  city: string;
  area: MetroArea;
  address: string;
  lat: number;
  lng: number;
  website?: string;
  tcgplayer?: string;
  /** One of Devin's regular shops. */
  favorite?: boolean;
}

export const METRO_AREAS: MetroArea[] = ['West Valley', 'North Valley', 'Central Phoenix', 'East Valley', 'Far East'];

export const METRO_SHOPS: MetroShop[] = [
  { id: 'deer-valley-collectibles', name: 'Deer Valley Collectibles', city: 'Anthem', area: 'North Valley', address: '42211 N 41st Dr Suite A149, Anthem, AZ 85086', lat: 33.86779, lng: -112.14751, website: 'https://www.deervalleycollectibles.com/' },
  { id: 'meeples-and-beyond', name: 'Meeples & Beyond', city: 'Phoenix (Norterra)', area: 'North Valley', address: '2450 W Happy Valley Rd Ste 1148, Phoenix, AZ 85085', lat: 33.71439, lng: -112.11148, website: 'https://meeplesandbeyond.com/' },
  { id: 'play-or-draw-surprise', name: 'Play or Draw — Surprise', city: 'Surprise', area: 'West Valley', address: '16551 N Dysart Rd Ste 116, Surprise, AZ 85378', lat: 33.63351, lng: -112.34154, tcgplayer: 'https://playordrawsurprise.tcgplayerpro.com/', favorite: true },
  { id: 'hobby-forge', name: 'Hobby Forge', city: 'Surprise', area: 'West Valley', address: '12851 W Bell Rd Ste 108, Surprise, AZ 85378', lat: 33.63784, lng: -112.33749, website: 'https://hobbyforge.com/' },
  { id: 'gamers-guild-north-phoenix', name: 'Gamers Guild AZ — North Phoenix', city: 'Phoenix', area: 'North Valley', address: '1818 W Bell Rd Suite 115, Phoenix, AZ 85023', lat: 33.64023, lng: -112.09807, website: 'https://www.gamersguildusa.com/' },
  { id: 'amazing-discoveries-glendale', name: 'Amazing Discoveries — Glendale', city: 'Glendale', area: 'North Valley', address: '4340 W Thunderbird Rd, Glendale, AZ 85306', lat: 33.61079, lng: -112.15194, website: 'https://www.amazingmtg.com/' },
  { id: 'game-outpost-phoenix', name: 'Game Outpost — North Phoenix', city: 'Phoenix', area: 'North Valley', address: '10210 N 32nd St Unit B-3, Phoenix, AZ 85028', lat: 33.57919, lng: -112.01406, website: 'https://gameoutpost.com/' },
  { id: 'phoenix-gaming-lounge', name: 'Phoenix Gaming Lounge', city: 'Phoenix', area: 'Central Phoenix', address: '4747 N Central Ave, Phoenix, AZ 85012', lat: 33.50640, lng: -112.07366, website: 'https://phxgl.com/' },
  { id: 'play-or-draw-avondale', name: 'Play or Draw — Avondale', city: 'Avondale', area: 'West Valley', address: '965 E Van Buren St Ste 116, Avondale, AZ 85323', lat: 33.44920, lng: -112.33855, tcgplayer: 'https://playordraw.tcgplayerpro.com/', favorite: true },
  { id: 'next-level-gaming', name: 'Next Level Gaming — Goodyear', city: 'Goodyear', area: 'West Valley', address: '756 N Dysart Rd, Goodyear, AZ 85338', lat: 33.45448, lng: -112.34251, website: 'https://www.nextlevelgamingaz.com/', tcgplayer: 'https://btdgamingtcg.tcgplayerpro.com/groups/yugioh', favorite: true },
  { id: 'westgate-cards-buckeye', name: 'Westgate Cards & Collectibles — Buckeye', city: 'Buckeye', area: 'West Valley', address: '860 S Watson Rd Ste 106, Buckeye, AZ 85326', lat: 33.43874, lng: -112.55894, website: 'https://www.westgatecards.com/' },
  { id: 'enchanted-lotus-games', name: 'Enchanted Lotus Games', city: 'Buckeye', area: 'West Valley', address: '114 S 5th St, Buckeye, AZ 85326', lat: 33.37023, lng: -112.58493, website: 'https://enchantedlotusgames.com/' },
  { id: 'prime-time-cards-tempe', name: 'Prime Time Cards — Tempe', city: 'Tempe', area: 'East Valley', address: '1250 E Apache Blvd #113, Tempe, AZ 85281', lat: 33.41518, lng: -111.91861, website: 'https://primetimetempe.com/' },
  { id: 'gamers-guild-tempe', name: 'Gamers Guild AZ — Tempe', city: 'Tempe', area: 'East Valley', address: '2223 S 48th St Suite C/D, Tempe, AZ 85282', lat: 33.40442, lng: -111.97647, website: 'https://www.gamersguildusa.com/' },
  { id: 'athoria-games', name: 'Athoria Games', city: 'Tempe', area: 'East Valley', address: '3136 S McClintock Dr Ste 11, Tempe, AZ 85282', lat: 33.39530, lng: -111.91061, website: 'https://www.athoriagames.com/' },
  { id: 'sun-valley-gaming', name: 'Sun Valley Gaming', city: 'Mesa', area: 'East Valley', address: '1017 S Gilbert Rd Suite 102, Mesa, AZ 85204', lat: 33.39649, lng: -111.78671, website: 'https://www.sunvalleygaming.com/' },
  { id: 'amazing-discoveries-gilbert', name: 'Amazing Discoveries — Gilbert', city: 'Gilbert', area: 'East Valley', address: '745 N Gilbert Rd Suite 114, Gilbert, AZ 85234', lat: 33.36375, lng: -111.78804, website: 'https://www.amazingmtg.com/' },
  { id: 'prime-time-cards-gilbert', name: 'Primetime Cards and Games — Gilbert', city: 'Gilbert', area: 'East Valley', address: '1550 N Stonehenge Dr #102, Gilbert, AZ 85233', lat: 33.37790, lng: -111.80461, website: 'https://primetimemagic.com/' },
  { id: 'amazing-discoveries-chandler', name: 'Amazing Discoveries — Chandler', city: 'Chandler', area: 'East Valley', address: '3875 W Ray Rd Ste 1, Chandler, AZ 85226', lat: 33.31875, lng: -111.90909, website: 'https://www.amazingmtg.com/' },
  { id: 'rekreation-games', name: 'Rekreation Games', city: 'Chandler', area: 'East Valley', address: '1075 S Arizona Ave Ste 1075-2, Chandler, AZ 85286', lat: 33.29115, lng: -111.83813, website: 'https://www.rekreationgames.com/' },
  { id: 'phoenix-cards-and-games', name: 'Phoenix Cards and Games', city: 'Apache Junction', area: 'Far East', address: '2015 W Apache Trail, Apache Junction, AZ 85120', lat: 33.41485, lng: -111.56783 },
];

export const directionsUrl = (s: MetroShop) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name.replace(/ — .*$/, '')}, ${s.address}`)}`;

/** Map bounds: Anthem (N) to San Tan Valley (S), Buckeye (W) to Apache Junction (E), with a little padding. */
export const MAP_BOUNDS = { latN: 33.93, latS: 33.10, lngW: -112.70, lngE: -111.45 };
/** Equirectangular projection matching the baked OpenStreetMap geometry in phoenix-geo.json (width 1000). */
const KX = Math.cos((33.5 * Math.PI) / 180);
export const MAP_W = 1000;
const MAP_SCALE = MAP_W / ((MAP_BOUNDS.lngE - MAP_BOUNDS.lngW) * KX);
export const MAP_H = (MAP_BOUNDS.latN - MAP_BOUNDS.latS) * MAP_SCALE;

export function project(lat: number, lng: number): { x: number; y: number } {
  return {
    x: (lng - MAP_BOUNDS.lngW) * KX * MAP_SCALE,
    y: (MAP_BOUNDS.latN - lat) * MAP_SCALE,
  };
}

export const CITY_LABELS: Array<{ name: string; lat: number; lng: number; anchor?: 'start' | 'middle' | 'end'; dx?: number; dy?: number }> = [
  { name: 'Anthem', lat: 33.856, lng: -112.112, dx: 16, dy: 2, anchor: 'start' },
  { name: 'Cave Creek', lat: 33.833, lng: -111.951, dy: 16 },
  { name: 'Surprise', lat: 33.630, lng: -112.368, dx: -34, dy: 4, anchor: 'end' },
  { name: 'Buckeye', lat: 33.370, lng: -112.584, dx: 4, dy: 34 },
  { name: 'Goodyear', lat: 33.435, lng: -112.358, dx: -30, dy: 34, anchor: 'end' },
  { name: 'Avondale', lat: 33.435, lng: -112.318, dx: 44, dy: 36, anchor: 'start' },
  { name: 'Glendale', lat: 33.539, lng: -112.186, dx: -40, dy: 26, anchor: 'end' },
  { name: 'Peoria', lat: 33.580, lng: -112.237, dx: -34, dy: -12, anchor: 'end' },
  { name: 'Phoenix', lat: 33.470, lng: -112.060, dy: 24 },
  { name: 'Scottsdale', lat: 33.500, lng: -111.905, dx: 6, dy: 4 },
  { name: 'Tempe', lat: 33.414, lng: -111.940, dx: -34, dy: 30, anchor: 'end' },
  { name: 'Mesa', lat: 33.415, lng: -111.745, dy: -22 },
  { name: 'Gilbert', lat: 33.340, lng: -111.760, dx: 22, dy: 26, anchor: 'start' },
  { name: 'Chandler', lat: 33.300, lng: -111.860, dx: 26, dy: 30, anchor: 'start' },
  { name: 'Apache Junction', lat: 33.415, lng: -111.550, dx: -4, dy: -24 },
  { name: 'San Tan Valley', lat: 33.175, lng: -111.560, dx: -6 },
  { name: 'Queen Creek', lat: 33.240, lng: -111.634, dx: 0, dy: -12 },
];
