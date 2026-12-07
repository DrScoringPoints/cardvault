/**
 * "Check local shops": Phoenix-area card shops within a radius of Goodyear, modeled on Devin's weekly Valley card hunt
 * (/workspace/card-hunt). Only real shop responses are shown as stock; shops with no queryable catalog are link-only.
 */

export const GOODYEAR = { lat: 33.454492, lng: -112.342469, label: 'Goodyear (756 N Dysart Rd)' };
export const DEFAULT_RADIUS_MI = 50;

type Query =
  | { kind: 'crystalcommerce'; base: string; location?: string; excludeLocations?: string[] }
  | { kind: 'tcgpro'; base: string }
  | { kind: 'shopify'; base: string };

export interface Shop {
  id: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  /** Live stock query, when the shop has a public catalog that answers normal requests. */
  query?: Query;
  /** Where "Search" opens; {q} is replaced with the card name. */
  searchUrl: string;
  /** Why a shop is link-only. */
  linkReason?: string;
  /** Shown before a check, e.g. a known limit of this shop's site. */
  note?: string;
}

const TCGPRO_REASON = "TCGplayer Pro answered 403 to CardVault's honest user agent (Dec 2026), including the home page and robots.txt.";
const CC_NOTE = 'Works, but their robots.txt asks non-Google robots to stay out, so CardVault only asks when you tap Check (one search, cached).';

const tcgproSearch = (base: string) => `${base}/search/products?q={q}&productLineName=YuGiOh`;

export const SHOPS: Shop[] = [
  { id: 'next-level-gaming', name: 'Next Level Gaming', city: 'Goodyear', address: '756 N Dysart Rd, Goodyear, AZ 85338', lat: 33.45079, lng: -112.34118, searchUrl: tcgproSearch('https://btdgamingtcg.tcgplayerpro.com'), linkReason: TCGPRO_REASON },
  { id: 'play-or-draw-avondale', name: 'Play or Draw', city: 'Avondale', address: '965 E Van Buren St Ste 116, Avondale, AZ 85323', lat: 33.44977, lng: -112.3384, searchUrl: tcgproSearch('https://playordraw.tcgplayerpro.com'), linkReason: TCGPRO_REASON },
  { id: 'samurai-comics-glendale', name: 'Samurai Comics', city: 'Glendale', address: '6808 N Dysart Rd #148, Glendale, AZ 85307', lat: 33.5375, lng: -112.341, searchUrl: 'https://stores.comichub.com/samurai_comics_glendale', linkReason: 'ComicHub store: card searches return nothing online (singles are sparse); sealed only.' },
  { id: 'westgate-cards-peoria', name: 'Westgate Cards & Collectibles', city: 'Peoria', address: '8550 N 91st Ave Ste 13, Peoria, AZ 85345', lat: 33.55821, lng: -112.25508, searchUrl: 'https://www.westgatecards.com/', linkReason: 'No searchable singles catalog online.' },
  { id: 'westgate-cards-buckeye', name: 'Westgate Cards & Collectibles', city: 'Buckeye', address: '860 S Watson Rd Ste 106, Buckeye, AZ 85326', lat: 33.43909, lng: -112.55654, searchUrl: 'https://www.westgatecards.com/', linkReason: 'No searchable singles catalog online.' },
  { id: 'hobby-forge', name: 'Hobby Forge', city: 'Surprise', address: '12851 W Bell Rd Ste 108, Surprise, AZ 85378', lat: 33.63855, lng: -112.33885, searchUrl: 'https://hobbyforge.com/search?q={q}', linkReason: 'Online search had no Yu-Gi-Oh products in the hunt.' },
  { id: 'play-or-draw-surprise', name: 'Play or Draw', city: 'Surprise', address: '16551 N Dysart Rd Ste 116, Surprise, AZ 85378', lat: 33.63488, lng: -112.34204, searchUrl: tcgproSearch('https://playordrawsurprise.tcgplayerpro.com'), linkReason: TCGPRO_REASON },
  { id: 'jandj-gaming-factory', name: 'J and J Gaming Factory', city: 'Glendale', address: '5140 W Peoria Ave #100, Glendale, AZ 85302', lat: 33.58199, lng: -112.16987, searchUrl: 'https://jandjgamingfactory.com/search?q={q}&type=product', linkReason: 'Public product search (Shopify) lists Yu-Gi-Oh boxes and decks only, no singles.' },
  { id: 'enchanted-lotus-games', name: 'Enchanted Lotus Games', city: 'Buckeye', address: '114 S 5th St, Buckeye, AZ 85326', lat: 33.37027, lng: -112.58496, searchUrl: 'http://www.enchantedlotusgames.com/', linkReason: 'No searchable singles catalog online.' },
  { id: 'amazing-discoveries-glendale', name: 'Amazing Discoveries', city: 'Glendale', address: '4340 W Thunderbird Rd, Glendale, AZ 85306', lat: 33.61079, lng: -112.15194, query: { kind: 'crystalcommerce', base: 'https://www.amazingmtg.com', location: 'glendale', excludeLocations: ['tucson'] }, note: CC_NOTE, searchUrl: 'https://www.amazingmtg.com/products/search?q={q}' },
  { id: 'phoenix-gaming-lounge', name: 'Phoenix Gaming Lounge', city: 'Phoenix', address: '4747 N Central Ave, Phoenix, AZ 85012', lat: 33.50638, lng: -112.07368, searchUrl: 'https://phxgl.com/', linkReason: 'Singles in store only; requests go through their "I Need Cards" form.' },
  { id: 'samurai-comics-phoenix', name: 'Samurai Comics', city: 'Phoenix', address: '1602 E Indian School Rd, Phoenix, AZ 85016', lat: 33.49478, lng: -112.04751, searchUrl: 'https://www.samuraicomics.com/', linkReason: 'No searchable singles catalog online.' },
  { id: 'gamers-guild-north-phoenix', name: 'Gamers Guild AZ', city: 'Phoenix', address: '1818 W Bell Rd Suite 115, Phoenix, AZ 85023', lat: 33.64021, lng: -112.09809, searchUrl: 'https://www.gamersguildusa.com/search?q={q}', linkReason: 'Online Yu-Gi-Oh listings are sealed only.' },
  { id: 'game-outpost-phoenix', name: 'Game Outpost', city: 'Phoenix', address: '10210 N 32nd St Unit B-3, Phoenix, AZ 85028', lat: 33.579, lng: -112.01309, searchUrl: 'https://gameoutpost.com/search?q={q}', linkReason: 'Online Yu-Gi-Oh inventory is sealed only.' },
  { id: 'meeples-and-beyond', name: 'Meeples & Beyond', city: 'Phoenix', address: '2450 W Happy Valley Rd Suite 1148, Phoenix, AZ 85085', lat: 33.71294, lng: -112.1123, searchUrl: 'https://meeplesandbeyond.com/search?q={q}', linkReason: 'Online Yu-Gi-Oh collection is empty.' },
  { id: 'mutinywerks', name: 'Mutinywerks', city: 'Phoenix', address: '9801 S 51st St OFC 7, Phoenix, AZ 85044', lat: 33.35824, lng: -111.97477, searchUrl: 'https://mutinywerks.com/search?q={q}', linkReason: 'Online Yu-Gi-Oh listings are sealed packs only.' },
  { id: 'gamers-guild-tempe', name: 'Gamers Guild AZ', city: 'Tempe', address: '2223 S 48th St Suite C/D, Tempe, AZ 85282', lat: 33.40438, lng: -111.97822, searchUrl: 'https://www.gamersguildusa.com/search?q={q}', linkReason: 'Online Yu-Gi-Oh listings are sealed only.' },
  { id: 'athoria-games', name: 'Athoria Games Tempe', city: 'Tempe', address: '3136 S McClintock Dr Suite 11, Tempe, AZ 85282', lat: 33.39524, lng: -111.90919, searchUrl: 'https://www.athoriagames.com/', linkReason: 'Google Sites page, no searchable catalog.' },
  { id: 'game-outpost-tempe', name: 'Game Outpost', city: 'Tempe', address: '5100 S McClintock Dr, Tempe, AZ 85282', lat: 33.37917, lng: -111.90931, searchUrl: 'https://gameoutpost.com/search?q={q}', linkReason: 'Online Yu-Gi-Oh inventory is sealed only.' },
  { id: 'amazing-discoveries-chandler', name: 'Amazing Discoveries', city: 'Chandler', address: '3875 W Ray Rd Suite 1, Chandler, AZ 85226', lat: 33.32002, lng: -111.90933, query: { kind: 'crystalcommerce', base: 'https://www.amazingmtg.com', location: 'chandler', excludeLocations: ['tucson'] }, note: CC_NOTE, searchUrl: 'https://www.amazingmtg.com/products/search?q={q}' },
  { id: 'rekreation-games', name: 'Rekreation Games', city: 'Chandler', address: '1075 S Arizona Ave #2, Chandler, AZ 85286', lat: 33.28633, lng: -111.84129, searchUrl: 'https://www.rekreationgames.com/brands/yu-gi-oh/', linkReason: 'Online Yu-Gi-Oh page is sealed boxes only.' },
  { id: 'game-outpost-chandler', name: 'Game Outpost', city: 'Chandler', address: '950 E Pecos Rd Ste 7, Chandler, AZ 85225', lat: 33.29173, lng: -111.82516, searchUrl: 'https://gameoutpost.com/search?q={q}', linkReason: 'Online Yu-Gi-Oh inventory is sealed only.' },
  { id: 'ronin-games-az', name: 'Ronin Games AZ', city: 'Mesa', address: '1337 S Gilbert Rd #123, Mesa, AZ 85204', lat: 33.39125, lng: -111.78824, searchUrl: 'https://www.tcgplayer.com/search/yugioh/product?q={q}&seller=Ronin%20Games%20AZ', linkReason: 'Sells singles through TCGplayer.com, which blocks app requests.' },
  { id: 'sun-valley-gaming', name: 'Sun Valley Gaming', city: 'Mesa', address: '1107 S Gilbert Rd Ste 107, Mesa, AZ 85204', lat: 33.39499, lng: -111.78823, query: { kind: 'crystalcommerce', base: 'https://www.sunvalleygaming.com' }, note: CC_NOTE, searchUrl: 'https://www.sunvalleygaming.com/products/search?q={q}' },
  { id: 'amazing-discoveries-gilbert', name: 'Amazing Discoveries', city: 'Gilbert', address: '745 N Gilbert Rd Suite 116, Gilbert, AZ 85234', lat: 33.36281, lng: -111.78973, query: { kind: 'crystalcommerce', base: 'https://www.amazingmtg.com', location: 'gilbert', excludeLocations: ['tucson'] }, note: CC_NOTE, searchUrl: 'https://www.amazingmtg.com/products/search?q={q}' },
  { id: 'game-outpost-mesa', name: 'Game Outpost', city: 'Mesa', address: '3460 E Southern Ave Ste 107, Mesa, AZ 85204', lat: 33.39377, lng: -111.75591, searchUrl: 'https://gameoutpost.com/search?q={q}', linkReason: 'Online Yu-Gi-Oh inventory is sealed only.' },
  { id: 'hyperion-games', name: 'Hyperion Games', city: 'Mesa', address: '4824 E Baseline Rd Ste 113, Mesa, AZ 85206', lat: 33.37929, lng: -111.73006, searchUrl: 'https://www.hyperiongames.shop/search?q={q}', linkReason: 'Online Yu-Gi-Oh collection is sealed only.' },
];

/** Straight-line miles (haversine). */
export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 3958.8, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function shopsWithin(radius = DEFAULT_RADIUS_MI, origin = GOODYEAR) {
  return SHOPS.map((s) => ({ ...s, miles: milesBetween(origin, s) })).filter((s) => s.miles <= radius).sort((a, b) => a.miles - b.miles);
}

export const searchLink = (s: Shop, q: string) => s.searchUrl.replace('{q}', encodeURIComponent(q));

/* ---------------- requests ---------------- */

export interface HttpReq { method: 'GET' | 'POST'; url: string; body?: string; json?: boolean }
export interface HttpRes { status: number; text: string }

/** 403/401/429 and similar blocks: show as link-only. Never retry with a different user agent. */
export function shopBlockReason(err: unknown): string | undefined {
  const m = String((err as Error)?.message ?? err);
  const st = /HTTP (\d+)/.exec(m)?.[1];
  if (st === '403' || st === '401') return `The shop blocked this request (${st}). Use the search link.`;
  if (st === '429') return 'The shop rate-limited this request. Use the search link, or try again later.';
  if (st === '502' || st === '503') return `The shop is temporarily unavailable (${st}). Use the search link.`;
  return undefined;
}

export type Http = (r: HttpReq) => Promise<HttpRes>;

export interface Listing {
  shopId: string;
  title: string;
  name: string;
  setCode: string;
  rarity: string;
  edition: string;
  condition: string;
  price: number;
  qty: number | null; // null = shop says in stock but gives no count
  url: string;
  location?: string;
  setName?: string;
}

const SET_CODE_RE = /\b([A-Z0-9]{2,5}-(?:EN[A-Z0-9]\d{2}|E?\d{3}))\b/;
const EDITION_RE = /(1st Edition|Unlimited Edition|Limited Edition|Unlimited)/i;
const RARITY_RE = /(Quarter Century Secret Rare|Platinum Secret Rare|Prismatic Secret Rare|Starlight Rare|Ghost Rare|Collector'?s Rare|Premium Gold Rare|Gold Rare|Secret Rare|Ultimate Rare|Ultra Rare|Super Rare|Short Print|Common|Rare)/i;

export const normName = (s: string) => s.toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9]+/g, ' ').trim();

/** The listing is this exact card: "Name - CODE - ...", "Name (7th Art) (Rarity)", or "Name [EN]". "Dark Magician Girl" is not "Dark Magician". */
export function titleMatchesCard(title: string, card: string): boolean {
  const c = normName(card);
  if (!c) return false;
  const base = title.split(' - ')[0].replace(/\s*[([].*$/, '');
  return normName(base) === c;
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** CrystalCommerce search page: each in-stock variant is an add-to-cart form with data-name / data-price / data-variant. */
export function parseCrystalCommerce(html: string, base: string, shopId: string): Listing[] {
  const out: Listing[] = [];
  const seen = new Set<string>();
  for (const block of html.split('<li class="product"').slice(1)) {
    const href = /href="(\/catalog\/[^"]+)"\s+itemprop="url"/.exec(block)?.[1];
    const url = href ? base + decode(href) : base;
    const formRe = /<form class="add-to-cart-form"([^>]*)>([\s\S]*?)<\/form>/g;
    let m: RegExpExecArray | null;
    while ((m = formRe.exec(block))) {
      const attrs = m[1];
      const attr = (k: string) => { const r = new RegExp(`data-${k}="([^"]*)"`).exec(attrs); return r ? decode(r[1]) : ''; };
      const vid = attr('vid');
      if (!vid || seen.has(vid)) continue;
      seen.add(vid);
      const title = attr('name');
      const price = parseFloat(attr('price').replace(/[$,]/g, ''));
      const variant = attr('variant'); // "Light Play: Glendale, English"
      const maxQty = /max="(\d+)"/.exec(m[2])?.[1];
      const qty = maxQty ? parseInt(maxQty, 10) : null;
      if (!title || !Number.isFinite(price) || qty === 0) continue;
      const [condPart] = variant.split(',');
      const [condition, location] = condPart.split(':').map((x) => x.trim());
      const code = SET_CODE_RE.exec(title)?.[1] ?? '';
      out.push({
        shopId, title, name: title.split(' - ')[0].trim(), setCode: code,
        rarity: RARITY_RE.exec(title.replace(/^[^-]+-/, ''))?.[1] ?? '', edition: EDITION_RE.exec(title)?.[1] ?? '',
        condition: condition || '', price, qty, url, location: location || undefined,
      });
    }
  }
  return out;
}

interface TcgProProduct { id: number; name: string; rarityName?: string; setName?: string; setUrlName?: string; productUrlName?: string; productLineUrlName?: string; customAttributes?: { number?: string } }
interface TcgProSkus { productId: number; skus: { conditionName: string; languageName?: string; price: number; quantity: number }[] }

export function tcgproSearchBody(q: string) {
  return JSON.stringify({ query: q, context: { productLineName: 'YuGiOh' }, filters: { availableItems: ['Include Out of Stock'] }, from: 0, size: 24 });
}

export function parseTcgPro(products: TcgProProduct[], skus: TcgProSkus[], base: string, shopId: string): Listing[] {
  const out: Listing[] = [];
  for (const p of products) {
    const s = skus.find((x) => x.productId === p.id);
    for (const k of s?.skus ?? []) {
      if (!(k.quantity > 0) || (k.languageName && k.languageName !== 'English')) continue;
      const ed = EDITION_RE.exec(k.conditionName)?.[1] ?? '';
      out.push({
        shopId, title: `${p.name} · ${p.setName ?? ''}`, name: p.name.replace(/\s*\(.*$/, ''), setCode: p.customAttributes?.number ?? '',
        rarity: p.rarityName ?? '', edition: ed, condition: k.conditionName.replace(EDITION_RE, '').trim(), price: k.price, qty: k.quantity,
        url: `${base}/catalog/${p.productLineUrlName ?? 'yugioh'}/${p.setUrlName ?? ''}/${p.productUrlName ?? ''}/${p.id}`,
        setName: p.setName,
      });
    }
  }
  return out;
}

interface ShopifySuggest { resources?: { results?: { products?: { title: string; price?: string; available?: boolean; url?: string; type?: string }[] } } }

export function parseShopify(json: ShopifySuggest, base: string, shopId: string): Listing[] {
  return (json.resources?.results?.products ?? []).filter((p) => p.available !== false).map((p) => ({
    shopId, title: p.title, name: p.title.split(/ - |\(|\[/)[0].trim(), setCode: SET_CODE_RE.exec(p.title)?.[1] ?? '',
    rarity: RARITY_RE.exec(p.title)?.[1] ?? '', edition: EDITION_RE.exec(p.title)?.[1] ?? '', condition: '',
    price: parseFloat(p.price ?? ''), qty: null, url: base + (p.url ?? '').split('?')[0],
  })).filter((l) => Number.isFinite(l.price));
}

/** Run one shop query. Throws on network/CORS failure so the caller can fall back to a link. */
export async function queryShop(shop: Shop, card: string, http: Http, maxPages = 3): Promise<Listing[]> {
  const q = shop.query;
  if (!q) return [];
  let list: Listing[] = [];
  if (q.kind === 'crystalcommerce') {
    for (let page = 1; page <= maxPages; page++) {
      const r = await http({ method: 'GET', url: `${q.base}/products/search?q=${encodeURIComponent(card)}&page=${page}` });
      if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
      const got = parseCrystalCommerce(r.text, q.base, shop.id);
      list.push(...got);
      if (!new RegExp(`[?&]page=${page + 1}\\b`).test(r.text.replace(/&amp;/g, '&'))) break;
    }
    if (q.excludeLocations) list = list.filter((l) => !q.excludeLocations!.some((x) => (l.location ?? '').toLowerCase().includes(x)));
    if (q.location) list = list.filter((l) => (l.location ?? '').toLowerCase().includes(q.location!));
  } else if (q.kind === 'tcgpro') {
    const r = await http({ method: 'POST', url: `${q.base}/api/catalog/search`, body: tcgproSearchBody(card), json: true });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    const products = (JSON.parse(r.text) as { products?: { items?: TcgProProduct[] } }).products?.items ?? [];
    const mine = products.filter((p) => titleMatchesCard(p.name, card));
    if (mine.length) {
      const s = await http({ method: 'GET', url: `${q.base}/api/inventory/skus?productIds=${mine.map((p) => p.id).join(',')}`, json: true });
      if (s.status !== 200) throw new Error(`HTTP ${s.status}`);
      list = parseTcgPro(mine, JSON.parse(s.text) as TcgProSkus[], q.base, shop.id);
    }
  } else if (q.kind === 'shopify') {
    const r = await http({ method: 'GET', url: `${q.base}/search/suggest.json?q=${encodeURIComponent(card)}&resources%5Btype%5D=product&resources%5Blimit%5D=10`, json: true });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    list = parseShopify(JSON.parse(r.text) as ShopifySuggest, q.base, shop.id);
  }
  return list.filter((l) => titleMatchesCard(l.name, card)).sort((a, b) => a.price - b.price);
}

/* ---------------- transport: native bridge on Android, fetch on the web ---------------- */

interface NativeShops { request(id: string, method: string, url: string, body: string): void }
declare global {
  interface Window { CardVaultShops?: NativeShops; __cvShopCb?: (id: string, status: number, b64: string) => void }
}

const pending = new Map<string, (r: HttpRes) => void>();
let seq = 0;

function utf8FromB64(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

export const hasNativeShops = () => typeof window !== 'undefined' && !!window.CardVaultShops;

const nativeHttp: Http = (r) => new Promise((resolve, reject) => {
  const id = `s${++seq}`;
  const t = setTimeout(() => { pending.delete(id); reject(new Error('timed out')); }, 30000);
  pending.set(id, (res) => { clearTimeout(t); resolve(res); });
  if (!window.__cvShopCb) {
    window.__cvShopCb = (rid, status, b64) => {
      const done = pending.get(rid);
      if (!done) return;
      pending.delete(rid);
      done({ status, text: b64 ? utf8FromB64(b64) : '' });
    };
  }
  window.CardVaultShops!.request(id, r.method, r.url, r.body ?? '');
});

const fetchHttp: Http = async (r) => {
  const res = await fetch(r.url, { method: r.method, body: r.body, headers: r.json ? { 'Content-Type': 'application/json', Accept: 'application/json' } : undefined });
  return { status: res.status, text: await res.text() };
};

export const defaultHttp = (): Http => (hasNativeShops() ? nativeHttp : fetchHttp);

export const RADIUS_KEY = 'cardvault-shop-radius';
export function getShopRadius(): number {
  try { const n = Number(localStorage.getItem(RADIUS_KEY)); return n > 0 ? n : DEFAULT_RADIUS_MI; } catch { return DEFAULT_RADIUS_MI; }
}
export function setShopRadius(n: number) { try { localStorage.setItem(RADIUS_KEY, String(n)); } catch { /* ignore */ } }
