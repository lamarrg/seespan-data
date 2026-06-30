// Resolve a disclosure filer (last name + state + chamber) to a bioguide_id,
// using crosswalk.json as the spine.
//
// crosswalk.json lives at this data repo's root (a committed build input,
// synced from the SeeSpan extension repo). Override the path with CROSSWALK_PATH.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_CROSSWALK = join(HERE, "..", "..", "crosswalk.json");

const norm = (s) => (s || "").toLowerCase().normalize("NFKD").replace(/[^a-z\s-]/g, "").trim();
const lastToken = (name) => norm(name).split(/\s+/).filter(Boolean).pop() || "";
const firstToken = (name) => norm(name).split(/\s+/).filter(Boolean)[0] || "";

export async function loadCrosswalk(path = process.env.CROSSWALK_PATH || DEFAULT_CROSSWALK) {
  const raw = JSON.parse(await readFile(path, "utf8"));
  const entries = raw.entries || [];
  // index by chamber|state -> [entries], so a filer only competes against
  // same-chamber, same-state members (cheap, and avoids cross-state surname clashes).
  const byChamberState = new Map();
  const senate = [];
  for (const e of entries) {
    const key = `${e.chamber}|${(e.state || "").toUpperCase()}`;
    if (!byChamberState.has(key)) byChamberState.set(key, []);
    byChamberState.get(key).push(e);
    if (e.chamber === "senate") senate.push(e);
  }
  return { entries, byChamberState, senate, path };
}

// filer: { last, first, state (2-letter), chamber }
// Returns the matched entry or null. Surname must match the entry's full_name
// last token or one of its aliases; first name breaks ties.
export function resolveFiler(cw, filer) {
  const key = `${filer.chamber}|${(filer.state || "").toUpperCase()}`;
  const pool = cw.byChamberState.get(key) || [];
  const last = norm(filer.last);
  if (!last) return null;

  const surnameMatches = pool.filter((e) => {
    if (lastToken(e.full_name) === last) return true;
    return (e.aliases || []).some((a) => norm(a) === last || lastToken(a) === last);
  });
  if (surnameMatches.length === 1) return surnameMatches[0];
  if (surnameMatches.length === 0) return null;

  // tie-break on first name (exact, then prefix)
  const first = firstToken(filer.first);
  const exact = surnameMatches.filter((e) => firstToken(e.full_name) === first);
  if (exact.length === 1) return exact[0];
  const prefix = surnameMatches.filter(
    (e) => first && (firstToken(e.full_name).startsWith(first) || first.startsWith(firstToken(e.full_name))),
  );
  if (prefix.length === 1) return prefix[0];
  return null; // ambiguous — don't guess
}

// Senate eFD search results carry the filer's name but not their state, so match
// a senator by surname across the whole 100-member pool, first name breaking ties.
// filer: { last, first }. Returns the matched entry or null.
export function resolveSenator(cw, filer) {
  const last = norm(filer.last);
  if (!last) return null;
  const surnameMatches = cw.senate.filter((e) => {
    if (lastToken(e.full_name) === last) return true;
    return (e.aliases || []).some((a) => norm(a) === last || lastToken(a) === last);
  });
  if (surnameMatches.length === 1) return surnameMatches[0];
  if (surnameMatches.length === 0) return null;

  const first = firstToken(filer.first);
  const exact = surnameMatches.filter((e) => firstToken(e.full_name) === first);
  if (exact.length === 1) return exact[0];
  const prefix = surnameMatches.filter(
    (e) => first && (firstToken(e.full_name).startsWith(first) || first.startsWith(firstToken(e.full_name))),
  );
  if (prefix.length === 1) return prefix[0];
  return null; // ambiguous — don't guess
}
