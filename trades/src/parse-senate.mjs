// Parse a Senate electronic Periodic Transaction Report HTML page into rows.
//
// The eFD electronic PTR is a clean HTML table (unlike the House PDFs), with
// columns: # | Transaction Date | Owner | Ticker | Asset Name | Asset Type |
// Type | Amount | Comment. We read those directly and normalise owner/type to
// the same shape the House parser emits, so build.mjs can merge both sides.

const toInt = (s) => Number(String(s).replace(/[^0-9]/g, "")) || 0;
const fmt = (n) => "$" + n.toLocaleString("en-US");

// Senate owner labels -> the House builder's 2-letter codes ("" = self).
const OWNER_MAP = {
  self: "",
  spouse: "SP",
  joint: "JT",
  "dependent child": "DC",
  child: "DC",
};

function mapType(raw) {
  const t = raw.toLowerCase();
  if (t.startsWith("purchase")) return "purchase";
  if (t.startsWith("sale")) return "sale";
  if (t.startsWith("exchange")) return "exchange";
  return "sale";
}

// Amount: "$1,001 - $15,000", the open-ended top bracket "$50,000,000 +", or a
// lone "$X". Kept as a disclosed range, never a point estimate (§7 honesty).
function parseAmount(text) {
  const figs = [...text.matchAll(/\$([\d,]+)/g)].map((m) => toInt(m[1]));
  if (figs.length === 0) return null;
  if (/\bOver\b/i.test(text) || /\+\s*$/.test(text.trim())) {
    const v = figs[figs.length - 1];
    return { low: v, high: v, range: `Over ${fmt(v)}` };
  }
  if (figs.length >= 2) {
    return { low: figs[0], high: figs[1], range: `${fmt(figs[0])} - ${fmt(figs[1])}` };
  }
  return { low: figs[0], high: figs[0], range: fmt(figs[0]) };
}

function decode(s) {
  return String(s)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#35;/g, "#")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ");
}

const cellText = (td) =>
  decode(td.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

const isoDate = (mdy) => {
  const m = mdy.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : "";
};

export function parseSenatePtr(html) {
  const rows = [];
  for (const tr of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => cellText(m[1]));
    // transaction rows: 9 columns, first cell is the row number
    if (cells.length < 9 || !/^\d+$/.test(cells[0])) continue;
    const [, txDate, ownerRaw, tickerRaw, assetRaw, , typeRaw, amountRaw] = cells;

    const amount = parseAmount(amountRaw);
    if (!amount) continue;

    const ticker = tickerRaw && tickerRaw !== "--" ? tickerRaw : "";
    rows.push({
      owner: OWNER_MAP[ownerRaw.toLowerCase()] ?? "",
      asset: assetRaw,
      ticker,
      type: mapType(typeRaw),
      transaction_date: isoDate(txDate),
      amount_low: amount.low,
      amount_high: amount.high,
      amount_range: amount.range,
    });
  }
  return rows;
}
