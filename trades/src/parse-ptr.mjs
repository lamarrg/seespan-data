// Parse a House Periodic Transaction Report PDF into transaction rows.
//
// Strategy: pdftotext -layout produces a regular table. Each transaction has an
// "anchor" line ending in:  <TYPE>  <txn date>  <notif date>  $low [- $high]
// Asset name / ticker / the high end of the amount can wrap onto the next
// (colon-free) line, so we fold those continuation lines in.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

// Anchor each transaction on TYPE + transaction date + notification date.
// The amount is read separately (it can be a range, an open-ended "Over $X" top
// bracket, or wrap onto the next line), so it's not part of the anchor.
// TYPE is one of: P (purchase), S / S (partial) (sale), E (exchange).
const ANCHOR = /\b(S \(partial\)|E|P|S)\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})/;

const TYPE_MAP = { P: "purchase", S: "sale", "S (partial)": "sale", E: "exchange" };

export async function pdfToText(pdfPath) {
  const { stdout } = await execFileP("pdftotext", ["-layout", pdfPath, "-"], {
    maxBuffer: 32 * 1024 * 1024,
  });
  return stdout;
}

const toInt = (s) => Number(String(s).replace(/[^0-9]/g, "")) || 0;
const fmt = (n) => "$" + n.toLocaleString("en-US");
const isoDate = (mdy) => {
  const [m, d, y] = mdy.split("/");
  return `${y}-${m}-${d}`;
};

// Page headers/footers that can appear mid-table and must NOT be folded into an
// asset name (they wrap onto the line after the last transaction on a page).
const HEADER_NOISE =
  /Transaction\s+Date|Notification|Owner\s+Asset|^\s*ID\s+Owner|Cap\.|Gains >|\$200\?|Filing ID #|Legislative Resource|For the complete list|I CERTIFY|Digitally Signed|Periodic Transaction Report/;

// A real "stop" line for continuation folding: the spaced-out labels
// (F  S : ..., S  O : ..., D : ...) all contain a colon; the next transaction is
// a new anchor. Blank/header/footer lines are *skipped* (a transaction can wrap
// across a page break), not treated as a stop.
const isStop = (line) => line.includes(":") || ANCHOR.test(line);
const isSkippable = (line) => line.trim() === "" || HEADER_NOISE.test(line);

// Read the disclosed amount from a row's amount region. Handles a normal range
// ("$1,001 - $15,000"), a wrapped high ("$15,001 -" then "$50,000"), and the
// open-ended top bracket ("Over $1,000,000"). Returns null if no figure found.
function parseAmount(text) {
  const figs = [...text.matchAll(/\$([\d,]+)/g)].map((m) => toInt(m[1]));
  if (figs.length === 0) return null;
  if (/\bOver\b/i.test(text)) {
    return { low: figs[0], high: figs[0], range: `Over ${fmt(figs[0])}` };
  }
  if (figs.length >= 2) {
    return { low: figs[0], high: figs[1], range: `${fmt(figs[0])} - ${fmt(figs[1])}` };
  }
  return { low: figs[0], high: figs[0], range: fmt(figs[0]) };
}

function extractTicker(text) {
  // Tickers appear in parens, all-caps: (NFLX), (BRK/B), (T). Skip "(partial)".
  const m = text.match(/\(([A-Z][A-Z0-9./-]{0,6})\)/);
  return m ? m[1] : "";
}

function cleanAsset(text) {
  return text
    .replace(/\([A-Z][A-Z0-9./-]{0,6}\)/g, " ") // ticker
    .replace(/\[[A-Z]{2}\]/g, " ") // asset-type code [ST]/[OT]/...
    .replace(/\$[\d,]+/g, " ") // wrapped dollar amounts
    .replace(/\b(Spouse\/DC|Spouse|Over)\b/gi, " ") // amount-column notes that wrap in
    .replace(/\s+/g, " ")
    .replace(/\s*[-–]\s*Common Stock\s*$/i, "")
    .replace(/,?\s*Common Stock\s*$/i, "")
    .trim();
}

export function parsePtrText(text) {
  const lines = text.split(/\r?\n/);
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(ANCHOR);
    if (!m) continue;
    const [, rawType, txd, notif] = m;
    const pre = lines[i].slice(0, m.index); // owner + asset head
    const restOfLine = lines[i].slice(m.index + m[0].length); // amount region (this line)

    // fold continuation lines (wrapped asset/ticker/amount). Skip blank lines and
    // repeated page headers/footers so a transaction that wraps across a page
    // break still reconnects with its tail; stop at the next marker/transaction.
    let cont = "";
    let contentLines = 0;
    for (let j = i + 1; j < lines.length && j <= i + 8; j++) {
      if (isStop(lines[j])) break;
      if (isSkippable(lines[j])) continue;
      cont += " " + lines[j];
      if (++contentLines >= 2) break;
    }

    const amount = parseAmount(restOfLine + " " + cont);
    if (!amount) continue; // no disclosed dollar figure → not a real transaction row

    // owner: leading 2-letter code (SP spouse / JT joint / DC dependent child); else self
    let head = pre.trim();
    let owner = "";
    const om = head.match(/^(SP|JT|DC)\b\s*/);
    if (om) {
      owner = om[1];
      head = head.slice(om[0].length);
    }

    const assetText = (head + " " + cont).trim();
    rows.push({
      owner,
      asset: cleanAsset(assetText),
      ticker: extractTicker(assetText),
      type: TYPE_MAP[rawType] || "sale",
      transaction_date: isoDate(txd),
      notification_date: isoDate(notif),
      amount_low: amount.low,
      amount_high: amount.high,
      amount_range: amount.range,
    });
  }
  return rows;
}
