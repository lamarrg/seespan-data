// Pure helpers for the sector taxonomy: load the committed maps and roll a
// 4-digit SEC SIC code up to a policy sector. No network, no fs side effects
// beyond reading the committed JSON inputs.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));

export async function loadSectorFiles(dir = HERE) {
  const read = async (f) => JSON.parse(await readFile(join(dir, f), "utf8"));
  const [tax, comm, sic, man, emp] = await Promise.all([
    read("taxonomy.json"),
    read("committee-sectors.json"),
    read("sic-sectors.json"),
    read("manual-tickers.json"),
    read("manual-employers.json"),
  ]);
  return {
    taxonomy: tax.sectors,
    committeeSectors: comm.committees,
    sicRules: sic.rules,
    manualTickers: man.tickers,
    manualEmployers: emp.employers,
  };
}

// First matching range wins (rules are ordered specific -> broad). Returns a
// sector string or null when no rule covers the code.
export function sicToSector(sic, rules) {
  const n = Number(sic);
  if (!Number.isFinite(n)) return null;
  for (const r of rules) {
    if (n >= r.range[0] && n <= r.range[1]) return r.sector;
  }
  return null;
}
