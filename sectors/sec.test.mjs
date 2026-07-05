import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchTickerCikMap, fetchSicForCik } from "./sec.mjs";

test("SEC company_tickers maps common tickers to CIKs", async (t) => {
  let map;
  try {
    map = await fetchTickerCikMap({});
  } catch {
    return t.skip("SEC unreachable");
  }
  assert.ok(map.size > 5000, `expected thousands of tickers, got ${map.size}`);
  assert.ok(map.has("LMT"), "LMT present");
  assert.ok(Number.isFinite(map.get("LMT")), "LMT -> numeric CIK");
});

test("SEC submissions returns a 4-digit SIC for a CIK", async (t) => {
  let map;
  try {
    map = await fetchTickerCikMap({});
  } catch {
    return t.skip("SEC unreachable");
  }
  const info = await fetchSicForCik(map.get("LMT"), {});
  assert.ok(info && /^37\d\d$/.test(info.sic), `LMT SIC should be 37xx, got ${info && info.sic}`);
});
