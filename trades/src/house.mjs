// House side: download the annual Financial Disclosure index, select Periodic
// Transaction Reports (filing type "P"), and fetch each PTR PDF (cached on disk).
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(HERE, "..", "cache");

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

async function fetchBuffer(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

// Download + extract <YEAR>FD.xml from the annual ZIP (cached).
export async function fetchIndexXml(year) {
  await mkdir(CACHE, { recursive: true });
  const xmlPath = join(CACHE, `${year}FD.xml`);
  if (await exists(xmlPath)) return readFile(xmlPath, "utf8");

  const zipPath = join(CACHE, `${year}FD.zip`);
  const buf = await fetchBuffer(
    `https://disclosures-clerk.house.gov/public_disc/financial-pdfs/${year}FD.zip`,
  );
  await writeFile(zipPath, buf);
  // poppler/zlib can't unzip a multi-file archive; use the system unzip.
  await execFileP("unzip", ["-o", zipPath, `${year}FD.xml`, "-d", CACHE]);
  return readFile(xmlPath, "utf8");
}

// Parse the index XML into filing records.
export function parseIndex(xml) {
  const recs = [];
  const tag = (block, t) => {
    const m = block.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`));
    return m ? m[1].trim() : "";
  };
  for (const m of xml.matchAll(/<Member>([\s\S]*?)<\/Member>/g)) {
    const b = m[1];
    recs.push({
      last: tag(b, "Last"),
      first: tag(b, "First"),
      suffix: tag(b, "Suffix"),
      filingType: tag(b, "FilingType"),
      stateDst: tag(b, "StateDst"),
      year: tag(b, "Year"),
      filingDate: tag(b, "FilingDate"),
      docId: tag(b, "DocID"),
    });
  }
  return recs;
}

// Periodic Transaction Reports only.
export function selectPtrs(recs) {
  return recs.filter((r) => r.filingType === "P" && /^\d+$/.test(r.docId));
}

export function ptrPdfUrl(year, docId) {
  return `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${docId}.pdf`;
}

// Download a PTR PDF (cached) and return its local path.
export async function fetchPtrPdf(year, docId) {
  await mkdir(CACHE, { recursive: true });
  const pdfPath = join(CACHE, `${docId}.pdf`);
  if (await exists(pdfPath)) return pdfPath;
  const buf = await fetchBuffer(ptrPdfUrl(year, docId));
  await writeFile(pdfPath, buf);
  return pdfPath;
}
