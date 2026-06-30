#!/usr/bin/env node
// Build data/trades.json from official congressional Periodic Transaction Reports.
//
// Usage:
//   node src/build.mjs [--year 2026] [--limit N] [--chamber house|senate|both]
//
// No API keys. Sources are public (see README). Scanned/paper PTRs that yield no
// machine-readable transactions are skipped and counted, never fabricated.
import { writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { loadCrosswalk, resolveFiler, resolveSenator } from "./crosswalk.mjs";
import { fetchIndexXml, parseIndex, selectPtrs, fetchPtrPdf, ptrPdfUrl } from "./house.mjs";
import { pdfToText, parsePtrText } from "./parse-ptr.mjs";
import { bootSession, listPtrs, fetchPtrHtml } from "./senate.mjs";
import { parseSenatePtr } from "./parse-senate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "..", "data"); // repo-root data/ (hosted output)

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : def;
}

function isoFromMdy(mdy) {
  const [m, d, y] = (mdy || "").split("/");
  if (!y) return "";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// ── House ────────────────────────────────────────────────────────────────────
async function buildHouse(cw, year, limit) {
  const xml = await fetchIndexXml(year);
  const ptrs = selectPtrs(parseIndex(xml)).slice(0, limit);
  console.log(`House ${year}: ${ptrs.length} PTR filings to process`);

  const trades = [];
  const resolved = new Set();
  const unresolved = new Set();
  let scanned = 0;
  let processed = 0;

  for (const rec of ptrs) {
    const state = (rec.stateDst || "").slice(0, 2).toUpperCase();
    const entry = resolveFiler(cw, { last: rec.last, first: rec.first, state, chamber: "house" });

    let rows;
    try {
      const pdf = await fetchPtrPdf(year, rec.docId);
      rows = parsePtrText(await pdfToText(pdf));
    } catch {
      rows = [];
    }
    process.stdout.write(`\r  ${++processed}/${ptrs.length} (${rec.last})            `);

    if (rows.length === 0) {
      scanned++; // no machine-readable transactions (likely scanned/paper) — skip, don't guess
      continue;
    }
    if (!entry) {
      unresolved.add(`${rec.last}, ${rec.first} (${state})`);
      continue;
    }

    resolved.add(entry.bioguide_id);
    const src = ptrPdfUrl(year, rec.docId);
    const disclosure = isoFromMdy(rec.filingDate);
    for (const r of rows) {
      trades.push({
        bioguide_id: entry.bioguide_id,
        last_name: rec.last,
        state,
        transaction_date: r.transaction_date,
        disclosure_date: disclosure,
        ticker: r.ticker,
        asset: r.asset,
        type: r.type,
        amount_low: r.amount_low,
        amount_high: r.amount_high,
        amount_range: r.amount_range,
        owner: r.owner,
        source_url: src,
      });
    }
  }
  if (processed) process.stdout.write("\n");
  return { trades, resolved, unresolved, scanned };
}

// ── Senate ───────────────────────────────────────────────────────────────────
async function buildSenate(cw, year, limit) {
  const session = await bootSession();
  let reports = await listPtrs(session, year);
  reports = reports.slice(0, limit);
  console.log(`Senate ${year}: ${reports.length} PTR filings to process`);

  const trades = [];
  const resolved = new Set();
  const unresolved = new Set();
  let scanned = 0;
  let processed = 0;

  for (const rep of reports) {
    process.stdout.write(`\r  ${++processed}/${reports.length} (${rep.last})            `);

    if (rep.isPaper) {
      scanned++; // scanned paper filing — no machine-readable table, skip
      continue;
    }
    let rows;
    try {
      rows = parseSenatePtr(await fetchPtrHtml(session, rep.uuid));
    } catch {
      rows = [];
    }
    if (rows.length === 0) {
      scanned++;
      continue;
    }
    const entry = resolveSenator(cw, { last: rep.last, first: rep.first });
    if (!entry) {
      unresolved.add(`${rep.last}, ${rep.first}`);
      continue;
    }

    resolved.add(entry.bioguide_id);
    const disclosure = isoFromMdy(rep.disclosureDate);
    for (const r of rows) {
      trades.push({
        bioguide_id: entry.bioguide_id,
        last_name: rep.last,
        state: (entry.state || "").toUpperCase(),
        transaction_date: r.transaction_date,
        disclosure_date: disclosure,
        ticker: r.ticker,
        asset: r.asset,
        type: r.type,
        amount_low: r.amount_low,
        amount_high: r.amount_high,
        amount_range: r.amount_range,
        owner: r.owner,
        source_url: rep.reportUrl,
      });
    }
  }
  if (processed) process.stdout.write("\n");
  return { trades, resolved, unresolved, scanned };
}

async function main() {
  const year = Number(arg("--year", String(new Date().getFullYear())));
  const limit = Number(arg("--limit", "0")) || Infinity;
  const chamber = arg("--chamber", "both").toLowerCase();

  const cw = await loadCrosswalk();
  console.log(`crosswalk: ${cw.entries.length} members (${cw.path})`);

  const results = [];
  if (chamber === "house" || chamber === "both") results.push(await buildHouse(cw, year, limit));
  if (chamber === "senate" || chamber === "both") results.push(await buildSenate(cw, year, limit));

  const trades = results.flatMap((r) => r.trades);
  const resolved = new Set(results.flatMap((r) => [...r.resolved]));
  const unresolved = new Set(results.flatMap((r) => [...r.unresolved]));
  const scanned = results.reduce((n, r) => n + r.scanned, 0);

  // newest disclosure first
  trades.sort((a, b) => (a.disclosure_date < b.disclosure_date ? 1 : -1));

  const payload = {
    generated_at: new Date().toISOString(),
    source:
      "U.S. House Clerk Financial Disclosures (disclosures-clerk.house.gov) and " +
      "U.S. Senate eFD (efdsearch.senate.gov) — Periodic Transaction Reports, " +
      "parsed from the official filings.",
    disclaimer:
      "Transaction amounts are disclosed as ranges, not exact figures. Covers " +
      "machine-readable (electronically filed) PTRs; scanned paper filings are omitted.",
    trade_count: trades.length,
    members_resolved: resolved.size,
    trades,
  };

  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "trades.json"), JSON.stringify(payload, null, 2) + "\n");

  console.log(`\nWrote data/trades.json`);
  console.log(`  trades:            ${trades.length}`);
  console.log(`  members resolved:  ${resolved.size}`);
  console.log(`  PTRs skipped (no machine-readable text / scanned/paper): ${scanned}`);
  console.log(`  filers unresolved against crosswalk: ${unresolved.size}`);
  if (unresolved.size) {
    console.log("    e.g. " + [...unresolved].slice(0, 8).join("; "));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
