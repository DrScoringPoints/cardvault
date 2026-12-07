# CardVault

A fast, good-looking tracker for a trading-card collection. Think "my spreadsheet, but with progress bars, a shopping list and card art." Your collection stays on this device unless you export a backup or turn on Sync.

- 📚 Binders and sets from your spreadsheet, plus a built-in catalog of every TCG main (core) and side booster
- ↔️ Previous and next arrows on a set or binder, in the same order as the dashboard
- 📊 Per-set completion bars, rarity breakdowns, overall collection worth (unique owned cards), and cost to complete as a range (cheapest Unlimited to priciest printing or 1st Edition)
- 🛒 A live **"cards I still need"** list, sortable by price, exportable to CSV
- ➕ Custom collections you name yourself, plus quick-add in binders: type a name, set or rarity to mark a specific printing owned
- 🔍 Search any card for its TCG printings, rarities, and prices
- 🖼️ Card text and art on demand, fetched at runtime from the free [YGOPRODeck API](https://ygoprodeck.com/api-guide/)
- 🔒 No backend, no sign-in, no ads, no analytics. JSON backup and optional Sync through a private GitHub repo

CardVault is built for the Yu-Gi-Oh! TCG, but the importer works with any sheet that has name / number / rarity / price / owned columns.

> **Not affiliated.** CardVault is an independent, personal-use hobby project. It is not affiliated with, endorsed by, or sponsored by Konami or YGOPRODeck. Yu-Gi-Oh! and all card names and artwork are the property of their respective owners. This repository contains **no card images, no card database dumps, and no personal collection data**; card info and image URLs are fetched at runtime and cached on this device.

## Run it

```bash
npm install
npm run dev        # local dev server
npm run build      # static site in dist/ (relative paths, host anywhere, e.g. GitHub Pages)
npm test           # importer and backup tests (use only made-up sample data)
npm run lint        # TypeScript strict check (also runs as part of build)
```

Open the app and press **Try with sample data**, or go to **Import**.

The same app also ships as an Android APK (a WebView shell, minSdk 26) that you can sideload. To build a signed release:

```bash
./android/build-apk.sh
```

That writes `artifacts/CardVault-<version>.apk`. You need Node, JDK 17, the Android SDK (`sdk.dir` in `android/local.properties`), and a keystore (`android/keystore.properties`, or `cardvault.keystoreProps` in `local.properties`). Signing keys, `keystore.properties`, and `local.properties` are not in this repository.

## Importing your spreadsheet

In Google Sheets choose **File → Download → Microsoft Excel (.xlsx)** (every tab at once) or download individual tabs as **.csv**, then drop the file(s) on the Import page. Files are parsed on this device and never uploaded.

The importer understands this layout (the same one used by the sample files in `samples/`):

| Tab type | Detected by | Becomes |
| --- | --- | --- |
| Set checklist | a header row with `Card #`, `Card Name`, `Rarity`, `Price USD`, `Owned` | a **set** collection |
| Binder | a header row with `Name`, `Set code #`, `Set`, `Rarity`, `TCGplayer Price`, `Owned` | a **binder** collection; gray/bold *pack-name* rows between cards become sections |
| Trunks | a tab with `Trunk Vol. N` blocks and an `Order / Set / Set Code / Binder Pages` table | groups sets on the dashboard and adds their binder pages |

Other tabs (home, shop lists, catalogs) are skipped. If the tab prints its own totals (`Total cards`, `Owned`, `Cost to complete`) the collection page shows **✓ matches your sheet** when CardVault's numbers agree.

Re-importing replaces collections with the same name; tick *Keep owned ticks I've made in the app* to preserve changes made in CardVault.

Validate an export from the command line without the UI:

```bash
CARDVAULT_EXPORT=/path/to/export.xlsx npx vitest run tests/real-export --silent=false
```


## Catalog of main and side boosters

On first open, CardVault fetches the public set list from `cardsets.php` and creates a collection for every TCG **main (core) booster** and **side booster**. The classification is a small curated list in `src/data/booster-sets.json` (set names and codes only — no card data). Unknown future sets fall back to a conservative heuristic (for example a new 4-letter-code ~100-card set is treated as a main booster; "Battles of Legend: …" and similar series are side boosters). Tins, structure decks, tournament packs, and promo products are skipped.

Sets already imported from your spreadsheet are matched by name or set code, so they are not duplicated and your owned ticks carry over. Open a catalog set to load its card list (`cardinfo.php?cardset=`), which is then cached in IndexedDB.

**New-set check:** at most once a day on open (and whenever you press **Check for new sets**), the set list is re-fetched. Newly classified main or side boosters appear with a **New** badge and a short notice.

## Custom collections

Press **+** (or **New collection**) to name a custom list, then add cards by searching the card database. You can rename a custom collection, or delete it (you'll be asked to confirm). Custom collections are included in JSON backups and in GitHub Sync.

## Card search, printings and prices

**Search** looks up any card in the YGOPRODeck database (not only cards you already track). Click a result for:

- **Printings / Sets** — each TCG printing: set name, set code, rarity, Unlimited price, and 1st Edition price where listed. Optional marks for which printing you have and whether it's 1st Ed
- **Rarities** — a count of which rarities exist
- **Prices** — the card's `tcgplayer_price` plus per-printing `set_price`, labeled *via YGOPRODeck, may lag TCGplayer*, with the time the data was fetched (America/Phoenix), and a link to search the card on TCGplayer

If a printing is already in one of your collections, the page shows whether you own it (matched by set code and rarity).

## Backup reminder

Your collection lives on this device. If you haven't exported a JSON backup or successfully synced to GitHub in 14 days, a banner offers one-click export (you can dismiss it for 7 days). Export also lives under **Import → Backup**. The banner hides as soon as you export or sync.

## Sync through a private GitHub repo

The web app and the Android app can share the same `collection.json` in a private GitHub repository. Each device needs the token pasted in once — the phone does not inherit it from your computer.

1. Create an empty **private** repository, for example `cardvault-data` (do not put the token in the repo).
2. On GitHub go to **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
3. Token owner: your account. Repository access: **Only select repositories**, and pick that one private repo.
4. Under Permissions → Repository permissions, set **Contents** to **Read and write**. Leave everything else as No access.
5. Generate the token, copy it once, and paste it into CardVault under **Import → Sync**. The default repository is `DrScoringPoints/cardvault-data` (you can change it).
6. Press **Save token**, then **Sync now**. Auto-sync on open and after changes is **off** unless you opt in with the checkbox.

The token is stored only on this device (the browser's local storage, or the app's WebView storage). It is never included in a JSON backup, never written to the repo, and never printed in logs or error messages. Use **Forget token** to remove it from this device. **Clear all my data** also forgets the token.

Sync uses the GitHub REST contents API. `collection.json` is read with the raw media type (or the blob API / `download_url`) so files over 1 MB can still be pulled. After merging, a PUT is skipped when the merged file matches the remote. A 409 / sha conflict is handled by re-pulling and re-merging once. Catalog card lists that can be rebuilt from the API are omitted from the file; owned ticks are kept. Merge rules (so Android can do the same):

- Document `version` is `1`.
- Collections are merged by `id` (imported, catalog, and custom).
- Each card tick uses `ownedUpdatedAt`; the later timestamp wins. If neither side has a timestamp, an owned tick is kept. Sheet imports stamp every card so an un-tick can sync.
- Deleted collections are recorded in `trashed` with a timestamp so a delete can sync.

## Privacy & data sources


- Collection data: stored on this device (IndexedDB, with a small localStorage copy so a tick isn't lost on reload). Use **Import → Export backup (JSON)** to keep a copy. Nothing is uploaded unless you turn on Sync.
- Card text, printings and prices: `https://db.ygoprodeck.com/api/v7/cardinfo.php`, serialised, cached 30 days in IndexedDB (well under their 20 req/s limit). Trailing variant suffixes such as "(extended art)" are stripped before a name lookup, with a fuzzy `fname=` fallback if the exact name misses. The set catalog comes from `cardsets.php` (cached a day).
- Card art: when **Show card art** is on (the default, under Import → Other), the app loads one image from YGOPRODeck's image host each time you open a card. Their [API guide](https://ygoprodeck.com/api-guide/) asks that you not continually hotlink images; this app does not re-host them, and relies on the browser's HTTP cache (the host sets a 31-day max-age) for repeat views. Turn the setting off if you prefer not to load art, or re-host the images yourself if you share this app more widely.
- Prices: sheet prices when you import them, plus YGOPRODeck set prices and a same-origin snapshot of tcgcsv TCGplayer market prices (`public/tcgcsv-prices.json`, Unlimited and 1st Edition where listed). The app does not call tcgcsv.com from the browser (that host has no CORS); the snapshot is refreshed in the Pages workflow.

## Tech

React + TypeScript + Vite, `read-excel-file` for `.xlsx`. No server. See `src/lib/importer.ts` for the sheet mapping.

## Roadmap

Optional price refresh, wishlist/quantity tracking.

## License

MIT for the code (see `LICENSE`). Third-party card content is not covered.
