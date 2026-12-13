# BRB Sales Tracker

A tiny sales tracker for a small booth/market business. Plain HTML, CSS and JavaScript — no build step, no server. All data lives in your browser's `localStorage`.

## Using it

- **Sell** — tap an item, a price (or *Custom*) and optionally a quantity. For a sale with several items, tap *+ Add to sale* and pick the next one. Then choose the payment method and *Record sale* (whatever is still selected is included). Optional note.
- **Pay out** — record money you spend (e.g. buying from another vendor): amount, what it was for, and how you paid (defaults to Cash). Cash payments come out of cash on hand.
- **Sales** — every sale (with all its items) in a grid with a running total, plus totals by payment method, paid out, net, cash on hand (starting cash + cash sales − cash paid out), and *Export CSV* (one row per item; rows from the same sale share a `sale_no`; payments are `payout` rows with a negative amount). Payments show in the grid in red, and the running total is net of them. Tap ✎ on any row to edit it (it opens in the Sell or Pay out tab with *Save changes* / *Cancel edit*), or ✕ to delete it.
- **Setup** — edit the items, prices and payment methods (tap *On/Off* to hide one for now, e.g. sold out of pots today, without deleting it); give an item an optional default price that is pre-selected when you tap it on Sell, which you can still override); set the starting cash balance; clear all sales to start a new event.

## Keeping your data safe

Data is stored per browser/device, so:

- **Install it** (iPhone Safari: Share → Add to Home Screen; Android/Chrome: menu → Install app). It then opens like an app and works offline. On iPhone this also keeps Safari from deleting the data after 7 days without a visit.
- The app asks the browser for **persistent storage** so its data isn't cleared when space runs low. Setup shows whether that was granted.
- A yellow **reminder** appears on the Sell tab when 15 or more sales, or any sale older than 6 hours, haven't been exported.
- **Setup → Download full backup** saves everything (items, prices, methods, starting cash, sales) as a JSON file. **Restore from backup** loads it on another device or after data is lost.

## Hosting on GitHub Pages

Settings → Pages → *Deploy from a branch* → pick the branch and `/ (root)`.
