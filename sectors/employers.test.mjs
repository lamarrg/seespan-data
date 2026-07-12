import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeEmployer, isNonEmployer, buildNameIndex } from "./employers.mjs";

test("normalizeEmployer canonicalizes case, punctuation, and corporate suffixes", () => {
  assert.equal(normalizeEmployer("The Blackstone Group L.P."), "BLACKSTONE");
  assert.equal(normalizeEmployer("Alphabet Inc."), "ALPHABET");
  assert.equal(normalizeEmployer("  google llc "), "GOOGLE");
  assert.equal(normalizeEmployer("GOLDMAN SACHS & CO."), "GOLDMAN SACHS");
  assert.equal(normalizeEmployer("CHARLES  POTOMAC CAPITAL, LLC"), "CHARLES POTOMAC CAPITAL");
  assert.equal(normalizeEmployer("U.S. Steel"), "US STEEL");
  assert.equal(normalizeEmployer(""), "");
  assert.equal(normalizeEmployer(null), "");
  assert.equal(normalizeEmployer("Moody’s Corporation"), normalizeEmployer("Moody's Corporation"));
});

test("isNonEmployer recognizes FEC non-employer boilerplate", () => {
  for (const s of ["RETIRED", "Not Employed", "N/A", "self-employed", "SELF EMPLOYED",
    "SELF", "NONE", "HOMEMAKER", "INFORMATION REQUESTED", "unemployed", "", "  "]) {
    assert.equal(isNonEmployer(s), true, `expected non-employer: "${s}"`);
  }
  for (const s of ["ANTHROPIC", "GENERAL ATOMICS", "MASS GENERAL HOSPITAL"]) {
    assert.equal(isNonEmployer(s), false, `expected employer: "${s}"`);
  }
});

test("buildNameIndex keys normalized titles, keeps one ticker per CIK, drops cross-CIK collisions", () => {
  const idx = buildNameIndex({
    0: { cik_str: 1652044, ticker: "GOOGL", title: "Alphabet Inc." },
    1: { cik_str: 1652044, ticker: "GOOG", title: "Alphabet Inc." },
    2: { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." },
    3: { cik_str: 111, ticker: "AAA", title: "Acme Corp" },
    4: { cik_str: 222, ticker: "BBB", title: "ACME CORP." },
  });
  assert.deepEqual(idx.get("ALPHABET"), { ticker: "GOOGL", cik: 1652044 });
  assert.deepEqual(idx.get("APPLE"), { ticker: "AAPL", cik: 320193 });
  assert.equal(idx.get("ACME"), undefined); // two different CIKs -> ambiguous -> dropped
});
