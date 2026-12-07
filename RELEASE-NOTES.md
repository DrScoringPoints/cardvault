# CardVault release notes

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
