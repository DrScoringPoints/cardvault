# CardVault release notes

## 1.0.5.9 (versionCode 25)
Rebuilt from 1.0.5.4 vc20 after the dev box was wiped on Dec 11, 2026 (the 1.0.5.5–1.0.5.8 source was only on that box). It brings back the 1.0.5.5–1.0.5.8 features and fixes all five of Beat's 1.0.5.8 fix-first items.

- Search: a word from a collection's name suggests that collection ("maze", "muertos", "maze mil"), not only its set code. Enter still opens a set only on an exact code.
- Set pages list rows in set-number order by default.
- Rarity chips: on an owned row, tapping another rarity of the same code adds it as another owned copy (extraOwned); tapping it again takes that copy off. Extra copies count in worth, Portfolio and copies, and travel with the owned tick through sync and backups.
- Narrow screens (≤420 px): rows, rarity chips and owned controls wrap; nothing scrolls sideways.
- Special Binder (A-Z): a card from a started set collection is not also in A-Z. Unowned A-Z rows of a started set leave A-Z; an owned one moves into the set's row. Default order: owned cards first in the order you got them, then unowned grouped by set and sorted A-Z. Binder slots are not moved.
- Camera scanner (Android): Scan button in the header. CameraX + ML Kit text recognition, model bundled in the APK, on-device. Reads the printed set code, then: one printing, clean read, not owned yet → added (NM ×1) with Undo, and the camera comes back; anything else opens the card to pick. "Stay on this card" opens the card after an add instead of the camera. Undo puts the row back and returns to the camera.

Beat 1.0.5.8 fix-first:
1. Duplicate scans: guarded by printing (set code + rarity), not card name, with a 10 s window on the web side and a 6 s ignore of the just-handled code on the camera side; a printing already owned anywhere is never auto-added again (the card opens instead).
2. Only an exact read auto-adds. Any corrected read (O→0, I→1, FN→EN, a space for the dash) opens the card panel with "Read as … (not a clean read)".
3. A-Z launch freeze: the A-Z fold and order are single-pass Map lookups that run once on load/sync and are no-ops after; the real collection (2,167 A-Z rows) loads and folds in ~5 ms in tests, and the A-Z page renders in ~0.7 s in headless Chrome.
4. Same-rarity A-Z merge: nothing is dropped. An owned A-Z copy merged into an owned set row of the same rarity becomes an extra copy with its own paid price, condition, edition, quantity, basis, add date and page/slot; into an unowned row it brings every owned field and its slot.
5. firebaselogging: the merged manifest removes Google datatransport's TransportBackendDiscovery service (and its CctBackendFactory backend), so ML Kit's usage-log events have no backend and are dropped on the phone instead of being uploaded to firebaselogging.googleapis.com.

- APK: arm64-v8a and x86_64 only (ML Kit's native library per ABI); the 32-bit armeabi-v7a and x86 libraries are left out. ~29 MB.
- New permission: ACCESS_NETWORK_STATE, pulled in by the ML Kit / datatransport libraries. The scanner itself is on-device.
- Telemetry leftovers: datatransport's JobInfoSchedulerService and AlarmManagerSchedulerBroadcastReceiver still ship with ML Kit, but they are inert because the upload backend is removed.

Fix pass after Beat's vc25 QA (Dec 11, 2026):
- Restored the 1.0.5.5 Extended Art / Alternate Art pricing: public/tcgcsv-prices.json is the Dec 9 snapshot from the 1.0.5.6 APK (40 Extended Art + 84 Alternate Art rows). MAMS-EN007 Ultra Rare (Extended Art) prices at $34.25 again, not the plain Ultra Rare price. scripts/refresh-reprint-prices.mjs again reads the art tag from the TCGplayer product name ("… (Extended Art)") and keeps the art product as its own rarity row when the same number + rarity also has a plain product, so future refreshes keep these rows.
- Restored the 3 card names missing from public/card-names.json (14,711 → 14,714, the 1.0.5.6 list).
- Multi-version scan: when a code with more than one rarity (or a corrected read, or an already-owned printing) opens the card page, the scan bar stays with a "Back to scanner" button, and tapping "I have this" on a rarity (or ticking the card owned) goes back to the camera, unless "Stay on this card" is checked.
- Stale Undo: a later scan that opens a card or reports a duplicate clears the previous add's Undo.
- Duplicate scan: shows "Back to scanner" and reopens the camera by itself after ~1.8 s. The camera's duplicate compare also treats B/8 and S/5 as the same, next to O/0 and I/1.
- Scan bar: more compact (two lines at 360 px). While it is open the page gets extra bottom padding so the bar never covers the bottom "I have this" row. The add bar hides itself ~6 s after an add.
- A-Z merge: an owned A-Z card merged into an unowned set row that already had a slot keeps the A-Z page/slot (the set row's own slot is kept only when the A-Z card has none).
- A-Z rule, pending Devin's preference: only *started* set collections (at least one owned card) pull their cards out of A-Z. This is our own pick, not Devin's decision. On his data 615 A-Z rows (11 owned) stay across 45 sets whose collection exists but isn't started, and 20 A-Z rows (3 owned) are cards he owns in another collection.

## 1.0.5.4 (versionCode 20)
- GTP2 ghost rows: the vc19 cleanup (move a mark, keep both marked, keep binder-placed) is replaced by one simple guard. A set row whose code prefix differs from the set's own, while the same card also has a row with the set's prefix, is dropped. It runs on the set fetch, on load, on backup import, and on the remote side and result of a sync merge, so a vc18-written remote cannot bring GTP2 back. No mark is moved. A row with another prefix that is a card's only row (Battle of Chaos Dark Magician 25TH-EN001) stays.
- Reload loop: once a set list is built (cardsLoaded true), the built list is the target. GFP2's target is 183, not YGOPRODeck's 187, so opening the set no longer refetches it, and its tile shows 183.
- Row ids: after a sync merge, duplicate row ids are renumbered so every row id in a collection is unique.
- Marks by stable key: price hydration pairs rows by set code + name instead of the array id. Owned toggles, printing, edition, date, qty/paid and remove use the id when it names one row, otherwise the stable key (set code + name) the screen passes, and do nothing if the target is still ambiguous. Duplicate ids can no longer put a mark on a different card.

## 1.0.5.4 (versionCode 19)
- Set pages: an extra row is only added for a code with the set's own prefix. YGOPRODeck lists GTP2-EN176, EN177, EN178 and EN182 in Ghosts From the Past: The 2nd Haunting; these are typo copies of the real GFP2 rows (tcgcsv has 183 GFP2 numbers and no GTP2). vc18 added them, so the set showed 187 rows. It shows 183 again, the same as 1.0.5.3. The real new rows stay: Maze of Muertos 127 (Uria MZMU-EN074), Magnificent Maestros 125, Battles of Legend: Terminal Revenge 118.
- GTP2 rows already saved by vc18 are removed on load, on backup import, after a sync merge and on a set-list reload. If a GTP2 row was marked and the real GFP2 row was not, the mark moves to the real row with the same time. If both rows are marked, both stay, so no mark is lost.
- Tests: the shop user-agent test now reads the app version from package.json.

## 1.0.5.4 (versionCode 18)
- GitHub sync: collection.json in cardvault-data passed 1 MB on Dec 6, 2026 at 9:59 PM. For files over 1 MB, GitHub's contents API answers with its own file details instead of the file, and sync read those details as the backup, so it stopped with "That backup is a different version (need version 1)". Sync now reads the file through the Git Data blob API first (up to 100 MB), then the other fallbacks, and never mistakes GitHub's details for a backup. If no source returns the file, sync stops with the "larger than 1 MB" message and writes nothing, so neither side is overwritten.
- Sync still merges: each card's owned mark follows its latest ownedUpdatedAt, so newer marks on the phone are kept and pushed up with anything newer from the repo.
- Set pages: when one card has two different codes in the same set (Uria, Lord of Searing Flames in Maze of Muertos is MZMU-EN000 Starlight Rare and MZMU-EN074 Rare), each code now gets its own row. Maze of Muertos shows 127 rows (was 126). Other codes found this way: Magnificent Maestros +1, Battles of Legend: Terminal Revenge +4. Same-code rarities (MZMU-EN020 Collector's Rare / Super Rare) stay one row with chips, regional code variants (DCR-030 / DCR-EN030) stay one row, and a saved mark stays on the row with its own code.

## 1.0.5.3 (versionCode 17)
- Set pages: when one set code has several rarities (Maze of Muertos MZMU-EN020 is Collector's Rare and Super Rare), the row shows a chip per rarity. Tap a chip to mark the card owned as that rarity. Before, the row only knew the first-listed rarity, so the Super Rare could not be marked. The owned rarity is saved as set code + rarity, and its own price is used in the row, totals and Portfolio.
- Card page, Printings / Sets: each rarity of a set code can now be marked with "I have this" on a plain set's row. Only the rarity you own shows "owned".
- Old marks on plain set rows (no saved printing, or the bare set code) move to set code + rarity on the rarity the row already showed, on load, backup import and sync. Nothing is unchecked and no timestamps change. Binders, custom lists and reprint-family sets (LOB, MRD, Spell Ruler, PSV, DCR, IOC) are unchanged.
- "To complete" on a set can now show a low–high range when an unowned card's set code has rarities with different prices (the cheapest to the priciest rarity).

## 1.0.5.2 (versionCode 16)
- Binder pages: drag a card to another slot on the same page (touch-friendly at 360 and 412, without the page jumping), or use Move to pick a page and slot several pages away. Putting a card into a taken slot inserts it there, like a real binder: later cards shift down one pocket, so page 1 slot 9 rolls onto page 2 slot 1, and the vacated slot closes up. An empty pocket stops the ripple instead of shifting the whole binder. Move and drag always use the full set or binder list, even when a search or filter is on — the filtered list is only for display, so a hidden card cannot share a slot. For a set with a page range (Code of the Duelist is 1–12), overflow stays inside that range so a pushed card does not land on the next set's first page in the same trunk. Binders without a range may still grow one page. The Move dialog shows the page cap, accepts whole numbers only, and explains an out-of-range or fractional page instead of silently clamping it. The drag handle is at least 44 px, and the binder nav and pockets sit below the sticky header (scroll margin and a sticky page bar). Cards with no saved slot are assigned a stable pocket inside the page range on first view, stamped once, so they do not flow after the range or churn sync on later opens. After a GitHub sync merge, a normalize pass breaks any shared slot: the later slotUpdatedAt keeps the pocket and the other card shifts. Every shifted or newly pinned card gets a saved page/slot and slotUpdatedAt. Empty pockets and a set's page range stay visible so you can drop into a hole. The new order survives a JSON export and reimport, GitHub sync (last slot change wins), and a sheet reimport — without wiping trunks or the sheet's binder page ranges. Sets inside a binder list by starting page (COTD, then MAMS, then BETB).
- Add-to-binder search ranks an official name first when the folded query matches it, so "xyz-dragon cannon" lists XYZ-Dragon Cannon ahead of VWXYZ-Dragon Catapult Cannon.
- ZTIN and Premium Collection Tin (PRC1) printings stay Limited Edition even when tcgcsv lists a 1st Edition price. "Collectible Tins 2003" (BPT) is not labeled Limited when tcgcsv only has an Unlimited price.
- A lone 1st Edition tcgcsv market row is kept as the snapshot price for modern printings that have no Unlimited row.

## 1.0.5.1 (versionCode 13)
- Name search treats hyphens, spaces and punctuation as equal (and ignores case), so "five-headed dragon", "five headed dragon" and "fiveheaded" all find Five-Headed Dragon, and "xyz-dragon cannon" or "xyz dragon cannon" find XYZ-Dragon Cannon. The same matcher is used when you add a card to a binder, on the Search page, in collection / need-list / portfolio filters, on the wishlist card picker, and when adding a Box Check pull. Set-code search is unchanged.
- Binders: each set page has a Binder control under the title. It shows the current binder (the same trunk field the spreadsheet's Trunks tab fills in), lets you pick an existing one, type a new name, or clear it, and has an optional pages field. A Binders item in the main nav lists each binder with its sets, card counts and completion; sets with no binder sit under "No binder." Tapping a set opens it. Renaming a binder updates every set in it. "No binder" lists only started or owned sets unless you tap Show all. Sets inside a binder follow the Trunks page order (for example COTD pages 1–12, then MAMS 13–26, then BETB 27–38). A binder is removed when its last set is cleared, and an empty leftover trunk is not revived on sync merge or written into a backup unless a set still points at it.
- Limited Edition tin and promo printings (for example Gold Sarcophagus Tin, Collectible Tins, 25th Anniversary Tin cards) show as Limited Edition. There is no 1st Edition prompt, and the price used is the Limited Edition TCGplayer market row, not 1st Edition or Unlimited. Mega Packs that come with some tins stay 1st Edition when tcgcsv lists them that way. Existing owned tin cards marked 1st Edition are moved to Limited Edition without losing quantity.
- After you add a card, the add-card box stays where it was, with its search field still in view and focused, so you can add the next card right away. The in-binder search is not focused and the page does not jump. Same behavior on binder add, a set page tick, the wishlist picker, Box Check pulls, and Add to wishlist on a card page.


## 1.0.5 (versionCode 10)
- Beat's two nits from 1.0.4: the remembered Collections scroll is saved while the page is still on screen and frozen when you tap a tile or leave (no more clamped position), and in-page jumps and focus stop below the sticky header (the 172 px phone header no longer covers them).
- `-PT` set codes (for example OP17-PT013) are treated as non-English, same as JP / JA / KR / TC / SC, so they no longer show up in the printing picker.
- Local shop stock, honest edition. CardVault asks shops only as itself (user agent `CardVault/1.0.5`), never as a browser. Amazing Discoveries (Glendale, Chandler, Gilbert) and Sun Valley Gaming are checked when you tap Check; answers are kept for 6 hours and shown with their age. Next Level Gaming, both Play or Draw locations, J and J Gaming Factory, and every other shop are clearly labeled links (TCGplayer Pro answers 403 to CardVault; J and J's public search lists boxes and decks only, no singles).

## 1.0.4.1 (versionCode 9)
- The printing picker is two levels. Level 1 is one row per set (for example "RA01-EN016 · 25th Anniversary Rarity Collection · 7 rarities", or "SDJ-022 · Starter Deck: Joey · 1 rarity"). The set you already own is marked "yours" and listed first; the rest are in set-code order. Tap a set with one rarity to pick it immediately. Tap a set with several to expand its rarities in place (one set open at a time), each with its price. Typing filters by set code or set name, so "Joey" or "SDJ" jumps straight to Starter Deck: Joey on Penguin Soldier.
- The picker lists every printing of the card: all of its card-data printings (for example Blue-Eyes Abyss Dragon's RA01-EN016 in all seven rarities, LDS2-EN015, MAMA-EN056, SDWD-EN007; Galaxy-Eyes Afterglow Dragon's RA01-EN017, LDS2-EN052, MAMA-EN057; Penguin Soldier's many sets including SDJ-022) plus any rarity tcgcsv lists at those numbers. It used to search whatever was cached, so a printing the cache hadn't seen (RA01 for these cards) was missing and typing RA01 said "No printings match". Typing now just narrows the card's own list.
- The picker opens right under the row you tapped (that row is outlined), with its search box in view above the keyboard. Only one is open at a time, and closing it leaves the page where it was.
- Prices for the Rarity Collection (RA01 to RA05): Collector's Rare and Ultimate Rare are shown as Prismatic Collector's Rare and Prismatic Ultimate Rare, which is how TCGplayer prices them, so they no longer show a dash. Older sets keep plain Ultimate Rare. Also matched: Starfoil, Ultra Rare (Pharaoh's Rare), and Short Print priced as Common. Printings you already marked still resolve.

## 1.0.4 (versionCode 7)
- Personal Binder and Special Binder (A-Z) lists show the printing you own on each owned row (set code, rarity, and 1st Ed if marked), e.g. SR01-EN000 · Ultra Rare. Tap it to open the printing picker and switch (price and basis follow the same rules as now). Import still keeps the printing from column B (number) and column D (rarity); older rows without an ownedPrinting mark are backfilled from the stored number.
- Collections is easier to browse on a phone: type chips (Core Boosters, Side Sets, Structure Decks, Tins, Promos, My Binders, plus Other), a sort menu (newest/oldest, A–Z, most/least complete, highest value, recently opened), a star to pin a set to the top, a Recently viewed strip, progress filters, era jump (DM through modern), a compact list of code / name / percent bar, a back-to-top button, and the scroll position remembered when you come back from a set. Sort, view, pins and recents sync with the collection; the All vs Started only header totals still ignore those filters.
- Portfolio History is Robinhood-style: a big total with today’s change in $ and % (green or red), range buttons 1W / 1M / 3M / 1Y / All, a line in the range’s gain color with a dotted start-value baseline, and touch-or-drag to scrub (the number and date follow your finger and snap back). With fewer than two snapshots it still draws a short flat line and says “History builds daily” — no past days are invented. A snapshot is saved on launch and after a sync, once per day. The value vs gain/loss toggle stays.
- Phone layout: the sticky header is solid and no longer covers the Add a card panel; long rarities (Quarter Century Secret Rare, Prismatic Secret Rare) wrap so the progress bar stays beside them; the main tabs scroll sideways on a phone (Need list, Box Check, and the rest stay fully readable). Header totals, tile titles, and card rows wrap or ellipsis instead of overlapping.

- Personal Binder (and other binders / custom lists): add a card by name or set code, pick the printing, and it is marked owned with today’s date and market basis. A Remove button on each row takes it off that list for good (with a confirm). Reload and sync keep the removal; other collections are unchanged.
- Search: short single-word names (Jinzo, Sangan, Exodia) search the card database again. Enter in the header only opens a set on an exact code (BETB, LART), not a prefix like pot or red.
- Spell Ruler (and similar) tiles count extra folded-in cards, so 105 rows show as 105.
- After an import, binder prices come from the tcgcsv snapshot first (no thousands of YGOPRODeck requests). Dashboard and set totals show the figure for cards already priced, with “Updating prices…” as a note rather than hiding the number.


## 1.0.3 (versionCode 4), bundles the 1.0.2 fixes

**Update both the phone app and the website.** Older versions (RC4, 1.0.1, 1.0.2) don't know the printing and
1st Edition marks, add dates, cost basis, wishlist or other 1.0.3 fields. If an old version syncs after this one, it can
erase those marks. Update every device you sync from before marking cards. From 1.0.3 on, sync and restore keep fields
this version doesn't know, so later updates don't have this problem.

### New
- Portfolio: worth history (daily snapshot in collection.json), gain/loss against cost basis (Robinhood-style), top 10, movers, recently added, trade list.
- Cost basis per owned card: the price you paid, or the market value when you checked it. Cards you already owned use the Dec 6, 2026 market. 7/30-day change counts price moves only.
- Add dates: each owned card shows "Added <date>" (first time it was checked; cards owned before 1.0.3 show Dec 6, 2026). Unchecking keeps the date and basis, so re-checking restores them. "Edit date" on the card page. Sort by "Date added".
- Wishlist with target prices and hits; `scripts/wishlist-check.mjs`.
- Check local shops on card pages: live stock from Valley shops within a radius of Goodyear (default 50 mi), link-only shops labeled.
- Condition and quantity per card, binder page view, set sort by value, shareable want list, Box Check page.
- Header counts every collection by default (Started-only toggle).
- Bulk "Mark all 1st Ed" / "Mark all Unlimited" on a set.
- "Prices as of <date>" on the dashboard; totals show "Updating prices…" until prices load.

### Fixed (from 1.0.2 RC1 QA)
- Prices are per card number and rarity (a Starlight price no longer lands on the Ultra Rare).
- 25th Anniversary and EU printings use their own price; quick-add, card pages and totals use the same price source.
- Upgrading with an old Magic Ruler tile no longer leaves two Spell Ruler tiles.
- A 1st Edition mark survives a card-list reload.
- The card page shows the printing you marked (labeled 25th Anniversary); prices don't wrap; no bare $0.00 in the count line; the high end of the cost range shows on set tiles only.
- Sticky group headers ("Special Binder (A-Z)") no longer cover the first card row.
