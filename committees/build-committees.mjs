#!/usr/bin/env node
// Build data/committees.json — each member's committee seats tagged with the
// policy sectors that committee has jurisdiction over. Source: the public-domain
// unitedstates/congress-legislators project. No API key.
//
// Usage: node committees/build-committees.mjs
import { writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadSectorFiles } from "../sectors/sic.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "data");
const MEMBERSHIP_URL =
  "https://unitedstates.github.io/congress-legislators/committee-membership-current.json";
const COMMITTEES_URL =
  "https://unitedstates.github.io/congress-legislators/committees-current.json";

// Membership keys are thomas_id for full committees and thomas_id+NN for
// subcommittees (e.g. HSAS03). Roll a membership key up to its parent full
// committee code by taking the longest committee thomas_id that is a prefix.
function parentCode(key, fullCodes) {
  if (fullCodes.has(key)) return key;
  // full codes are 4 chars; subcommittee keys are 4-char parent + digits.
  const base = key.slice(0, 4);
  return fullCodes.has(base) ? base : null;
}

// Pure core (unit-tested): join membership + committee names + sector map.
export function buildMembers(membership, committeesMeta, committeeSectors) {
  const nameByCode = new Map(committeesMeta.map((c) => [c.thomas_id, c.name]));
  const fullCodes = new Set(committeesMeta.map((c) => c.thomas_id));
  // bioguide -> Map(code -> { committee, code, role, sectors })
  const acc = new Map();

  for (const [key, roster] of Object.entries(membership)) {
    const code = parentCode(key, fullCodes);
    if (!code) continue;
    const sectors = committeeSectors[code];
    if (!sectors || !sectors.length) continue; // no mapped sector -> drop
    const isFull = key === code;
    for (const m of roster) {
      if (!m.bioguide) continue;
      if (!acc.has(m.bioguide)) acc.set(m.bioguide, new Map());
      const byCode = acc.get(m.bioguide);
      const existing = byCode.get(code);
      const role = m.title || (existing && existing.role) || "Member";
      // Prefer a full-committee title over a subcommittee one.
      if (!existing) {
        byCode.set(code, { committee: nameByCode.get(code) || code, code, role, sectors });
      } else if (isFull && m.title) {
        existing.role = m.title;
      }
    }
  }

  const members = {};
  for (const [bio, byCode] of acc) members[bio] = [...byCode.values()];
  return members;
}

async function main() {
  const { committeeSectors } = await loadSectorFiles();
  const [membership, committeesMeta] = await Promise.all([
    fetch(MEMBERSHIP_URL).then((r) => r.json()),
    fetch(COMMITTEES_URL).then((r) => r.json()),
  ]);
  const members = buildMembers(membership, committeesMeta, committeeSectors);

  const payload = {
    generated_at: new Date().toISOString(),
    source:
      "unitedstates/congress-legislators committee-membership-current + committees-current " +
      "(public domain); sectors from seespan-data/sectors/committee-sectors.json.",
    member_count: Object.keys(members).length,
    members,
  };
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "committees.json"), JSON.stringify(payload, null, 2) + "\n");
  console.log(`Wrote data/committees.json (${Object.keys(members).length} members with sector-mapped seats)`);
}

// Only run main() when invoked directly (not when imported by the test).
if (process.argv[1] && process.argv[1].endsWith("build-committees.mjs")) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
