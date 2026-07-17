# seespan-data

The data pipeline for the [SeeSpan](https://github.com/lamarrg/seespan) Chrome
extension. It builds the four datasets the extension reads — **campaign
contributions**, **congressional stock trades**, **committee memberships**,
and **stock-ticker policy sectors** — from official public sources, and
publishes them as JSON the extension fetches over a CDN.

The extension itself never calls these APIs and ships no keys; all data
collection happens here, at build time.

## Layout

```
crosswalk.json              shared build INPUT — the bioguide spine (synced from the extension repo)
data/                       PUBLISHED OUTPUT — what the extension fetches
  ├── contributions.json
  ├── trades.json
  ├── committees.json
  └── ticker-sectors.json
contributions/              FEC contributions builder
  ├── build-contributions.mjs
  └── fec.js
trades/                     House + Senate PTR trades builder
  ├── src/{build,house,senate,parse-ptr,parse-senate,crosswalk}.mjs
  └── README.md             (details on the trades pipeline + sources)
committees/                 committee-membership builder
  └── build-committees.mjs
sectors/                    policy-sector taxonomy + ticker/committee classification
  ├── taxonomy.json, sic-sectors.json, manual-tickers.json, committee-sectors.json
  ├── build-sectors.mjs, sic.mjs, sec.mjs
  └── employers.mjs, manual-employers.json  (donor-sector groundwork, not yet wired in — see decisions.md)
```

## Builders

### Trades — `npm run build:trades`
Parses official Periodic Transaction Reports from the **U.S. House Clerk**
(`disclosures-clerk.house.gov`) and the **U.S. Senate eFD**
(`efdsearch.senate.gov`). No API key. Amounts are kept as disclosed ranges;
scanned/paper filings with no machine-readable text are skipped and counted,
never fabricated. Writes `data/trades.json`.

```
node trades/src/build.mjs [--year 2026] [--chamber house|senate|both] [--limit N]
```

### Contributions — `npm run build:contributions`
Queries the **FEC OpenFEC API** (Schedule A) for each member's principal
committee, aggregates the top individual donors, and keys them by
`bioguide_id`. Needs one FEC key (free): copy `.env.example` to `.env` and set
`FEC_API_KEY`. The build is **resumable and rate-limit-resilient** (it skips
members already present, checkpoints, and waits out 429s). Writes
`data/contributions.json`.

```
node contributions/build-contributions.mjs [--limit N] [--senate] [--fresh]
```

### Committees — `npm run build:committees`
Builds `data/committees.json` (committee seats per member with policy sectors baked in) from
the **unitedstates/congress-legislators** `committee-membership.yaml` and
`committees-current.yaml` (public domain, free). Sector assignment uses the curated
`sectors/committee-sectors.json` map (committee `thomas_id` → one or more policy-sector
labels). No API key required.

```
node committees/build-committees.mjs
```

### Sectors (ticker classification) — `npm run build:sectors`
Builds `data/ticker-sectors.json` mapping stock tickers to policy sectors, using
**SEC EDGAR SIC codes** (free, official, no key) as the classification source. Pipeline:
`sectors/sic-sectors.json` ordered SIC-range rules (first-match-wins) + per-ticker
overrides in `sectors/manual-tickers.json` for foreign ADRs and domestic names whose SIC
places them in the wrong policy bucket. ETFs and funds are left unclassified rather than
guessed. The `sectors/` folder is committed and auditable.

```
node sectors/build-sectors.mjs
```

The policy sectors (~15 buckets: Energy, Finance, Pharma & Health, Defense & Aerospace,
Agriculture, Technology, etc.) align with the congressional committee structure rather than
investor-economic taxonomies like GICS — making them meaningful for the correlation view
that joins committee seats to trades.

## crosswalk.json

The `bioguide_id` spine both builders resolve filers against. It is generated
in the extension repo (`scripts/build-crosswalk.mjs`, from
`unitedstates/congress-legislators`) and committed here as a build input. When
congressional membership changes, regenerate it there and copy the file over.

## Hosting

All four files in `data/` (`contributions.json`, `trades.json`,
`committees.json`, `ticker-sectors.json`) are served to the extension via
jsDelivr-over-GitHub; the extension's `HOSTED_BASE_URL` points at
`https://cdn.jsdelivr.net/gh/lamarrg/seespan-data@main/data`, fetches each file
daily, caches it, and falls back to its own bundled snapshot if the host is
unreachable.

## Secrets

`.env` (the FEC key) is gitignored — never commit it. The trades builder needs
no keys. `**/cache/` (downloaded PTR PDFs/HTML) is gitignored too.
