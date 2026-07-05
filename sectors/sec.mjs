// SEC EDGAR client: ticker -> CIK -> SIC. Free, official, no key. SEC requires a
// descriptive User-Agent and rate-limits to ~10 req/s; responses are cached on
// disk so re-runs are cheap and gentle.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CACHE = join(HERE, "cache");
const UA = "SeeSpan data builder (contact: outing.sorbets-0m@icloud.com)";

async function cachedJson(url, cachePath, fetchImpl) {
  if (existsSync(cachePath)) return JSON.parse(await readFile(cachePath, "utf8"));
  const res = await (fetchImpl || fetch)(url, { headers: { "User-Agent": UA, "Accept": "application/json" } });
  if (!res.ok) throw new Error(`SEC ${url}: HTTP ${res.status}`);
  const json = await res.json();
  await mkdir(dirname(cachePath), { recursive: true });
  await writeFile(cachePath, JSON.stringify(json));
  return json;
}

export async function fetchTickerCikMap({ fetchImpl, cacheDir = DEFAULT_CACHE } = {}) {
  const data = await cachedJson(
    "https://www.sec.gov/files/company_tickers.json",
    join(cacheDir, "company_tickers.json"),
    fetchImpl,
  );
  const map = new Map();
  for (const row of Object.values(data)) {
    if (row && row.ticker) map.set(String(row.ticker).toUpperCase(), Number(row.cik_str));
  }
  return map;
}

export async function fetchSicForCik(cik, { fetchImpl, cacheDir = DEFAULT_CACHE } = {}) {
  if (!Number.isFinite(Number(cik))) return null;
  const padded = String(cik).padStart(10, "0");
  const data = await cachedJson(
    `https://data.sec.gov/submissions/CIK${padded}.json`,
    join(cacheDir, "sic", `CIK${padded}.json`),
    fetchImpl,
  );
  if (!data || !data.sic) return null;
  return { sic: String(data.sic), name: data.name || "" };
}
