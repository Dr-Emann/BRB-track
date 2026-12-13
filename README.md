# BRB Sales Tracker

A tiny sales tracker for a small booth/market business. Plain HTML, CSS and JavaScript — no build step, no server. All data lives in your browser's `localStorage`.

## Using it

- **Sell** — tap an item, a price (or *Custom*), and a payment method, then *Record sale*. Optional quantity and note.
- **Sales** — every sale in a grid with a running total, plus totals by payment method, cash on hand (starting cash + cash sales), and *Export CSV*.
- **Setup** — edit the items, prices and payment methods; set the starting cash balance; clear all sales to start a new event.

## Keeping your data safe

Data is stored per browser/device, so:

- **Install it** (iPhone Safari: Share → Add to Home Screen; Android/Chrome: menu → Install app). It then opens like an app and works offline. On iPhone this also keeps Safari from deleting the data after 7 days without a visit.
- The app asks the browser for **persistent storage** so its data isn't cleared when space runs low. Setup shows whether that was granted.
- A yellow **reminder** appears on the Sell tab when 15 or more sales, or any sale older than 6 hours, haven't been exported.
- **Setup → Download full backup** saves everything (items, prices, methods, starting cash, sales) as a JSON file. **Restore from backup** loads it on another device or after data is lost.

## Hosting on GitHub Pages

Settings → Pages → *Deploy from a branch* → pick the branch and `/ (root)`.
