# BRB Sales Tracker

A tiny sales tracker for a small booth/market business. Plain HTML, CSS and JavaScript — no build step, no server. All data lives in your browser's `localStorage`.

## Using it

- **Sell** — tap an item, a price (or *Custom*), and a payment method, then *Record sale*. Optional quantity and note.
- **Sales** — every sale in a grid with a running total, plus totals by payment method, cash on hand (starting cash + cash sales), and *Export CSV*.
- **Setup** — edit the items, prices and payment methods; set the starting cash balance; clear all sales to start a new event.

Data is stored per browser/device. Export the CSV regularly as a backup — clearing browser data deletes it.

## Hosting on GitHub Pages

Settings → Pages → *Deploy from a branch* → pick the branch and `/ (root)`.
