// Senate side: drive the eFD search at efdsearch.senate.gov.
//
// The site gates everything behind a one-time "terms of use" acceptance, and its
// search is a CSRF-protected DataTables AJAX endpoint. Flow:
//   1. GET  /search/home/            -> CSRF token + session cookie
//   2. POST /search/home/            -> accept the prohibition agreement (302)
//   3. POST /search/report/data/     -> paginated JSON list of reports
//   4. GET  /search/view/ptr/<uuid>/ -> the electronic PTR HTML page (cached)
// Electronic PTRs live under /ptr/; scanned paper filings under /paper/ are
// skipped (no machine-readable table), mirroring the House scanned-PDF policy.
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(HERE, "..", "cache", "senate");
const BASE = "https://efdsearch.senate.gov";
const REPORT_TYPE_PTR = 11; // "Periodic Transaction Report"

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/126 Safari/537.36";

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

// Minimal cookie jar (Node fetch has no jar).
function makeJar() {
  const jar = new Map();
  return {
    absorb(res) {
      const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const c of sc) {
        const [pair] = c.split(";");
        const i = pair.indexOf("=");
        if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
    },
    header() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    get(k) {
      return jar.get(k);
    },
  };
}

// Bootstrap a session: load home, grab CSRF, accept the terms agreement.
// Returns { jar, csrf } for subsequent requests.
export async function bootSession() {
  const jar = makeJar();
  let res = await fetch(`${BASE}/search/home/`, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`eFD home HTTP ${res.status}`);
  jar.absorb(res);
  const html = await res.text();
  const m = html.match(/name=['"]csrfmiddlewaretoken['"]\s+value=['"]([^'"]+)['"]/);
  const csrf = (m && m[1]) || jar.get("csrftoken");
  if (!csrf) throw new Error("eFD: no CSRF token on home page");

  res = await fetch(`${BASE}/search/home/`, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: `${BASE}/search/home/`,
      Cookie: jar.header(),
    },
    body: new URLSearchParams({ csrfmiddlewaretoken: csrf, prohibition_agreement: "1" }),
    redirect: "manual",
  });
  // 302 -> /search/ on success; anything else means the gate didn't open.
  if (res.status !== 302) throw new Error(`eFD: terms acceptance returned ${res.status}`);
  jar.absorb(res);
  return { jar, csrf: jar.get("csrftoken") || csrf };
}

async function fetchReportPage(session, start, length, startDate, endDate) {
  const form = new URLSearchParams();
  form.append("draw", "1");
  form.append("start", String(start));
  form.append("length", String(length));
  form.append("report_types", `[${REPORT_TYPE_PTR}]`);
  form.append("filer_types", "[]");
  form.append("submitted_start_date", startDate);
  form.append("submitted_end_date", endDate);
  form.append("candidate_state", "");
  form.append("senator_state", "");
  form.append("office_id", "");
  form.append("first_name", "");
  form.append("last_name", "");

  const res = await fetch(`${BASE}/search/report/data/`, {
    method: "POST",
    headers: {
      "User-Agent": UA,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-CSRFToken": session.csrf,
      "X-Requested-With": "XMLHttpRequest",
      Referer: `${BASE}/search/`,
      Cookie: session.jar.header(),
    },
    body: form,
  });
  if (!res.ok) throw new Error(`eFD search HTTP ${res.status}`);
  return res.json();
}

// List every Periodic Transaction Report filed in the given year.
// Each item: { first, last, uuid, isPaper, reportUrl, disclosureDate (M/D/Y) }.
export async function listPtrs(session, year) {
  const startDate = `01/01/${year} 00:00:00`;
  const endDate = `01/01/${year + 1} 00:00:00`;
  const length = 100;
  const out = [];
  let start = 0;
  while (true) {
    const j = await fetchReportPage(session, start, length, startDate, endDate);
    const rows = j.data || [];
    for (const r of rows) {
      const href = (r[3].match(/href="([^"]+)"/) || [])[1] || "";
      const uuid = (href.match(/\/(?:ptr|paper)\/([0-9a-f-]+)\//) || [])[1] || "";
      out.push({
        first: stripTags(r[0]),
        // the surname column appends suffixes ("King, Jr.", "Hagerty, IV") — keep
        // only the surname so it matches the crosswalk / its aliases.
        last: stripTags(r[1]).split(",")[0].trim(),
        uuid,
        isPaper: href.includes("/paper/"),
        reportUrl: href.startsWith("http") ? href : `${BASE}${href}`,
        disclosureDate: stripTags(r[4]),
      });
    }
    if (start + length >= (j.recordsTotal || rows.length)) break;
    start += length;
  }
  return out;
}

// Fetch an electronic PTR page (cached on disk by uuid).
export async function fetchPtrHtml(session, uuid) {
  await mkdir(CACHE, { recursive: true });
  const file = join(CACHE, `${uuid}.html`);
  if (await exists(file)) return readFile(file, "utf8");
  const res = await fetch(`${BASE}/search/view/ptr/${uuid}/`, {
    headers: { "User-Agent": UA, Cookie: session.jar.header(), Referer: `${BASE}/search/` },
  });
  if (!res.ok) throw new Error(`eFD PTR ${uuid} HTTP ${res.status}`);
  const html = await res.text();
  await writeFile(file, html);
  return html;
}

const stripTags = (s) =>
  String(s)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
