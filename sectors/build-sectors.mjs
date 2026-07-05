#!/usr/bin/env node
// Build data/ticker-sectors.json — every ticker present in trades.json mapped to
// a policy sector via SEC EDGAR (ticker -> CIK -> SIC -> sector), with a curated
// manual gap-fill for foreign/OTC names SEC can't classify. No API key.
//
// Usage: node sectors/build-sectors.mjs
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadSectorFiles, sicToSector } from "./sic.mjs";
import { fetchTickerCikMap, fetchSicForCik } from "./sec.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function distinctTickers(trades) {
  const set = new Set();
  for (const t of trades) {
    const tk = (t.ticker || "").trim().toUpperCase();
    if (tk && tk !== "--" && tk !== "N/A") set.add(tk);
  }
  return [...set].sort();
}

async function main() {
  const { sicRules, manualTickers } = await loadSectorFiles();
  const trades = JSON.parse(await readFile(join(ROOT, "data", "trades.json"), "utf8")).trades || [];
  const tickers = distinctTickers(trades);
  console.log(`${tickers.length} distinct tickers in trades.json`);

  const cikMap = await fetchTickerCikMap({});
  const out = {};
  const unresolved = [];

  for (const tk of tickers) {
    // Manual override wins (foreign/OTC gap-fill).
    if (manualTickers[tk]) { out[tk] = { ...manualTickers[tk], sic: manualTickers[tk].sic || null }; continue; }
    const cik = cikMap.get(tk);
    if (!cik) { unresolved.push(tk); continue; }
    let info = null;
    try { info = await fetchSicForCik(cik, {}); } catch { /* skip on transient error */ }
    await sleep(120); // ~8 req/s, under SEC's limit
    const sector = info ? sicToSector(info.sic, sicRules) : null;
    if (sector) out[tk] = { sector, sic: info.sic, name: info.name };
    else unresolved.push(tk);
  }

  const payload = {
    generated_at: new Date().toISOString(),
    source: "SEC EDGAR (company_tickers.json + data.sec.gov submissions SIC), rolled up to policy sectors via seespan-data/sectors/sic-sectors.json; manual gap-fill in manual-tickers.json.",
    ticker_count: Object.keys(out).length,
    tickers: out,
  };
  await mkdir(join(ROOT, "data"), { recursive: true });
  await writeFile(join(ROOT, "data", "ticker-sectors.json"), JSON.stringify(payload, null, 2) + "\n");

  console.log(`Wrote data/ticker-sectors.json (${Object.keys(out).length}/${tickers.length} classified)`);
  console.log(`Unresolved (${unresolved.length}) — mostly ETFs/funds/foreign ADRs; add real companies to manual-tickers.json:`);
  console.log("  " + unresolved.join(" "));
}

main().catch((err) => { console.error(err); process.exit(1); });
