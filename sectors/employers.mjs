// Pure helpers for classifying FEC donor-employer strings into policy sectors.
// Precision over recall: only exact, confident matches classify; everything
// else stays unmapped and renders honestly as "no classified donations".

// Trailing corporate suffixes carry no identity signal; stripping them lets
// "BLACKSTONE INC" and "THE BLACKSTONE GROUP L.P." share one key.
const SUFFIXES = new Set([
  "INC", "INCORPORATED", "CORP", "CORPORATION", "CO", "COMPANY", "COS",
  "LLC", "LLP", "LP", "LTD", "PLC", "PC", "PA", "GROUP", "HOLDINGS", "&",
]);

// Occupation-as-employer boilerplate in FEC filings — not classifiable.
const NON_EMPLOYER =
  /^(not employed|unemployed|retired|self[- ]?employed|self|none|n\/?a|homemaker|housewife|philanthropist|investor|private investor|information requested( per best efforts)?|requested|best efforts)$/i;

export function normalizeEmployer(s) {
  let v = String(s || "")
    .toUpperCase()
    .replace(/\./g, "")        // "L.P." -> "LP", "U.S." -> "US"
    .replace(/[,''()\/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (v.startsWith("THE ")) v = v.slice(4);
  const words = v.split(" ");
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1])) words.pop();
  return words.join(" ");
}

export function isNonEmployer(raw) {
  const v = String(raw || "").trim();
  return !v || NON_EMPLOYER.test(v);
}

// SEC company_tickers.json ({ "0": {cik_str, ticker, title}, ... }) ->
// Map<normalized title, {ticker, cik}>. Share classes of the SAME company
// (GOOG/GOOGL) keep the first ticker; the same title on DIFFERENT CIKs is
// ambiguous and dropped entirely.
export function buildNameIndex(companyTickers) {
  const map = new Map();
  const dropped = new Set();
  for (const row of Object.values(companyTickers || {})) {
    if (!row || !row.title) continue;
    const key = normalizeEmployer(row.title);
    if (!key || dropped.has(key)) continue;
    const cik = Number(row.cik_str);
    const existing = map.get(key);
    if (existing && existing.cik !== cik) { map.delete(key); dropped.add(key); continue; }
    if (!existing) map.set(key, { ticker: String(row.ticker || "").toUpperCase(), cik });
  }
  return map;
}
