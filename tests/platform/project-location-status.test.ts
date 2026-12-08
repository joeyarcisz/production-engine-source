import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LocationStatus, ProjectLocationStatus } from "@prisma/client";
import {
  DEFAULT_PROJECT_LOCATION_STATUS,
  parseProjectLocationStatus,
} from "@/lib/project-location-status";

/**
 * The Locations tab offers six project-location statuses. Two of them, "Needs
 * Permit" and "Needs attention", were not values ProjectLocationStatus could
 * hold: the type had been given LocationStatus's vocabulary (CONSIDERING,
 * OPTIONED, CONTRACTED, REJECTED, WRAPPED) instead of the donor's.
 *
 * Both routes normalized an unrecognized status to SCOUTING, so picking either
 * one returned 200 and stored Scouting. The producer watched their choice
 * revert with no error, and the production book, which colors all six, had two
 * branches the database could never reach.
 */

const TAB = "app/app/production/projects/[id]/tabs/LocationsTab.tsx";
const CREATE = "app/api/production/projects/[id]/locations/route.ts";
const UPDATE = "app/api/production/projects/[id]/locations/[locationId]/route.ts";
const MIGRATION =
  "prisma/migrations/20260827000000_project_location_status_vocabulary/migration.sql";

const read = (path: string) => readFileSync(path, "utf8");

/** The `value:` entries of a `const NAME = [...]` picker table. */
function pickerValues(source: string, name: string): string[] {
  const start = source.indexOf(`const ${name} = [`);
  assert.ok(start > 0, `${name} not found`);
  const end = source.indexOf("];", start);
  return [...source.slice(start, end).matchAll(/value: "([A-Z_]+)"/g)].map(
    (match) => match[1],
  );
}

test("every status the tab offers is one the column can hold", () => {
  // This is the whole defect in one assertion. A picker entry with no enum
  // value behind it cannot fail loudly: it saves, and it saves something else.
  const tab = read(TAB);
  const allowed = new Set<string>(Object.values(ProjectLocationStatus));
  const offered = pickerValues(tab, "PROJECT_LOCATION_STATUSES");
  assert.ok(offered.length > 0);
  for (const value of offered) {
    assert.ok(allowed.has(value), `${value} is offered but not in the enum`);
  }
  // The tab's other table drives Location.status, a different enum. It drifted
  // into this one once already, which is how the wrong vocabulary got here.
  const locationAllowed = new Set<string>(Object.values(LocationStatus));
  for (const value of pickerValues(tab, "LOCATION_STATUSES")) {
    assert.ok(locationAllowed.has(value), `${value} is not a LocationStatus`);
  }
});

test("the enum is the donor's six, in the donor's order", () => {
  assert.deepEqual(Object.values(ProjectLocationStatus), [
    "SCOUTING",
    "HOLD",
    "CONFIRMED",
    "NEEDS_PERMIT",
    "BLOCKED",
    "RELEASED",
  ]);
  // The five that were here instead belong to LocationStatus. Leaving them
  // would leave the same trap: a value nothing can set and nothing can show.
  for (const gone of ["CONSIDERING", "OPTIONED", "CONTRACTED", "REJECTED", "WRAPPED"]) {
    assert.ok(!(gone in ProjectLocationStatus), `${gone} is still on the type`);
  }
});

test("the production book can color every status the column can hold", () => {
  const book = read("app/app/production/projects/[id]/book/ProductionBookView.tsx");
  const cases = book.slice(book.indexOf("function formatProjectLocationStatus"));
  for (const value of Object.values(ProjectLocationStatus)) {
    assert.match(cases, new RegExp(`case "${value}":`), value);
  }
});

test("a status the type cannot hold is rejected, not quietly replaced", () => {
  const parsed = parseProjectLocationStatus("OPTIONED");
  assert.equal(parsed.ok, false);
  assert.ok(parsed.ok === false && parsed.allowed.includes("NEEDS_PERMIT"));

  assert.deepEqual(parseProjectLocationStatus(42), {
    ok: false,
    allowed: Object.values(ProjectLocationStatus),
  });
});

test("an absent status still takes the default", () => {
  for (const value of [null, undefined, "", "   "]) {
    assert.deepEqual(
      parseProjectLocationStatus(value),
      { ok: true, status: null },
      JSON.stringify(value),
    );
  }
  assert.equal(DEFAULT_PROJECT_LOCATION_STATUS, "SCOUTING");
});

test("a producer's spacing and casing are not a rejection", () => {
  for (const spelling of ["NEEDS_PERMIT", "needs permit", "Needs-Permit", " needs_permit "]) {
    assert.deepEqual(
      parseProjectLocationStatus(spelling),
      { ok: true, status: "NEEDS_PERMIT" },
      spelling,
    );
  }
});

test("both routes answer 400 rather than storing a different status", () => {
  for (const path of [CREATE, UPDATE]) {
    const source = read(path);
    assert.match(source, /parseProjectLocationStatus\(body\.status\)/, path);
    assert.match(source, /projectLocationStatusError\(status\.allowed\)/, path);
    // The per-route copies are gone: two normalizers is how they disagreed.
    assert.doesNotMatch(source, /function normalizeProjectLocationStatus/, path);
  }
});

test("the migration rebuilds the type and lands existing rows somewhere visible", () => {
  const sql = read(MIGRATION);
  assert.match(sql, /ALTER TYPE "ProjectLocationStatus" RENAME TO "ProjectLocationStatus_old"/);
  assert.match(sql, /CREATE TYPE "ProjectLocationStatus" AS ENUM/);
  assert.match(sql, /DROP TYPE "ProjectLocationStatus_old"/);
  assert.match(sql, /SET DEFAULT 'SCOUTING'/);
  // Postgres cannot drop an enum value, so the rebuild has to say what happens
  // to a row written between this being authored and deployed.
  for (const gone of ["CONSIDERING", "OPTIONED", "CONTRACTED", "REJECTED", "WRAPPED"]) {
    assert.match(sql, new RegExp(`WHEN '${gone}'`), gone);
  }
  assert.match(
    read("prisma/schema.prisma"),
    /status\s+ProjectLocationStatus @default\(SCOUTING\)/,
  );
});
