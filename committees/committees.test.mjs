import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMembers } from "./build-committees.mjs";

const COMMITTEES_META = [
  { thomas_id: "HSAS", name: "House Committee on Armed Services" },
  { thomas_id: "HSBU", name: "House Committee on the Budget" },
];
const MEMBERSHIP = {
  HSAS: [{ bioguide: "A000001", title: "Chairman" }, { bioguide: "B000002" }],
  HSAS03: [{ bioguide: "A000001", title: "Chair" }], // subcommittee -> rolls up to HSAS
  HSBU: [{ bioguide: "A000001" }],                    // no sector mapping -> dropped
};
const COMMITTEE_SECTORS = { HSAS: ["Defense & Aerospace"] };

test("member gets sector-tagged committees; subcommittees roll to parent; unmapped dropped", () => {
  const members = buildMembers(MEMBERSHIP, COMMITTEES_META, COMMITTEE_SECTORS);
  const a = members.A000001;
  assert.ok(a, "A000001 present");
  // Only ONE HSAS row (parent), not duplicated by the subcommittee, and no HSBU row.
  assert.equal(a.length, 1);
  assert.equal(a[0].code, "HSAS");
  assert.equal(a[0].committee, "House Committee on Armed Services");
  assert.equal(a[0].role, "Chairman"); // full-committee title preferred over sub
  assert.deepEqual(a[0].sectors, ["Defense & Aerospace"]);
  // B000002 sits on HSAS only -> Member role.
  assert.equal(members.B000002[0].role, "Member");
});
