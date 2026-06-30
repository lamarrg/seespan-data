# seespan-trades-builder

Standalone builder that turns **official congressional financial disclosures** into
the `trades.json` file the [SeeSpan](../../seespan2) browser extension reads.

This project is intentionally **separate from the extension**. The extension never
calls these sources at runtime — it only reads the JSON this builder produces. There
are **no API keys or secrets** here; every source below is public.

## Data sources (disclosed, public)

- **U.S. House** — Clerk of the House, Financial Disclosure reports.
  Annual index ZIP: `https://disclosures-clerk.house.gov/public_disc/financial-pdfs/<YEAR>FD.zip`
  (contains `<YEAR>FD.xml`, one record per filing). Periodic Transaction Reports
  (filing type `P`) are individual PDFs:
  `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/<YEAR>/<DocID>.pdf`
- **U.S. Senate** — Electronic Financial Disclosure (eFD) search:
  `https://efdsearch.senate.gov/`. The site gates search behind a one-time
  terms-of-use acceptance and a CSRF-protected DataTables AJAX endpoint; the
  builder accepts the agreement, lists Periodic Transaction Reports for the year,
  and reads each **electronic** PTR's HTML transaction table. Scanned **paper**
  PTRs (`/search/view/paper/…`) are skipped, like scanned House PDFs.

## What it does

1. **Fetch** the House annual index + the Senate eFD PTR list, select Periodic
   Transaction Reports.
2. **Download** each House PTR PDF / Senate PTR HTML page (cached under `cache/`
   so re-runs are cheap).
3. **Parse** the transactions — House via `pdftotext -layout` (poppler), Senate
   via its HTML table — for asset, ticker, buy/sell/exchange, transaction date,
   and the disclosed **dollar range**.
4. **Resolve** each filer to a `bioguide_id` using the extension's `crosswalk.json`
   (House: chamber+state+surname; Senate: chamber-wide surname, since eFD search
   rows omit state).
5. **Write** `out/trades.json` in the exact schema the extension's `src/trades.js` reads.

Honesty constraints (match the extension's PRD §7):
- Amounts are kept as **ranges**, never invented point values.
- **Scanned/paper PTRs that yield no machine-readable text are skipped, not guessed**,
  and counted in the output metadata.

## Requirements

- Node ≥ 20
- `pdftotext` (poppler) on PATH — macOS: `brew install poppler`

## Usage

```sh
node src/build.mjs --year 2026                      # House + Senate PTRs → out/trades.json
node src/build.mjs --year 2026 --chamber senate     # one chamber only (house|senate|both)
node src/build.mjs --year 2026 --limit 20           # quick run, first 20 PTRs per chamber
CROSSWALK_PATH=/path/to/crosswalk.json node src/build.mjs
```

Then copy `out/trades.json` into the extension's `data/` (or host it and point
`HOSTED_BASE_URL` in the extension's `src/datasets.js` at it).
