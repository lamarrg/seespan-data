import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSectorFiles, sicToSector } from "./sic.mjs";
import { normalizeEmployer } from "./employers.mjs";

test("every sector used in maps exists in the taxonomy", async () => {
  const { taxonomy, committeeSectors, sicRules, manualTickers, manualEmployers } = await loadSectorFiles();
  const known = new Set(taxonomy);
  for (const [code, sectors] of Object.entries(committeeSectors))
    for (const s of sectors)
      assert.ok(known.has(s), `committee ${code} -> unknown sector "${s}"`);
  for (const r of sicRules)
    assert.ok(known.has(r.sector), `sic rule ${r.range} -> unknown sector "${r.sector}"`);
  for (const [t, v] of Object.entries(manualTickers))
    assert.ok(known.has(v.sector), `manual ticker ${t} -> unknown sector "${v.sector}"`);
  for (const [e, v] of Object.entries(manualEmployers)) {
    assert.ok(known.has(v.sector), `manual employer ${e} -> unknown sector "${v.sector}"`);
    assert.ok(v.note && typeof v.note === "string", `manual employer ${e} missing note`);
  }
});

test("manual-employer keys are self-canonical (already normalized)", async () => {
  const { manualEmployers } = await loadSectorFiles();
  for (const e of Object.keys(manualEmployers))
    assert.equal(e, normalizeEmployer(e), `key not normalized: "${e}"`);
});

test("sicToSector maps verified anchors correctly", async () => {
  const { sicRules } = await loadSectorFiles();
  assert.equal(sicToSector(3760, sicRules), "Defense & Aerospace"); // Guided missiles
  assert.equal(sicToSector(3724, sicRules), "Defense & Aerospace"); // Aircraft engines
  assert.equal(sicToSector(2911, sicRules), "Oil & Gas / Energy");  // Petroleum refining
  assert.equal(sicToSector(3674, sicRules), "Big Tech / Software"); // Semiconductors (override before 3600s)
  assert.equal(sicToSector(6021, sicRules), "Banking & Finance");   // Commercial banks
  assert.equal(sicToSector(2834, sicRules), "Pharma & Health");     // Pharmaceutical prep
  assert.equal(sicToSector(9999, sicRules), null);                  // no rule
});
