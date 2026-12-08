import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * Scheduling a tech scout or a recce.
 *
 * The defect: `TechScout` and `Recce` were fully built and completely
 * unreachable. Two byte-identical Prisma models, four routes between them, both
 * registered for tenant scoping, and no UI anywhere. No page, no component, and
 * no lib read or wrote either one. Neither collection route had a GET either,
 * so even the API could not answer what was already booked. A producer could
 * not schedule a scout, and could not have seen one if a row had somehow
 * existed.
 *
 * They are one `LocationVisit` with a type now, because the difference between
 * the two is who walks the location and why, not what gets stored.
 */

const COMPONENT = "components/admin/LocationVisits.tsx";
const TAB = "app/app/production/projects/[id]/tabs/LocationsTab.tsx";
const COLLECTION =
  "app/api/production/projects/[id]/locations/visits/route.ts";
const ITEM =
  "app/api/production/projects/[id]/locations/visits/[visitId]/route.ts";
const SCHEMA = "prisma/schema.prisma";
const HELPERS = "lib/location-visits.ts";

test("the Locations tab mounts the visits section", () => {
  const tab = readFileSync(TAB, "utf8");
  assert.match(
    tab,
    /import LocationVisits from "@\/components\/admin\/LocationVisits"/,
  );
  assert.match(tab, /<LocationVisits/);
});

test("the section gets the project and the location it renders under", () => {
  // Both halves matter: the routes are nested under the project, and the
  // component filters the project's visits down to this one location.
  const call = readFileSync(TAB, "utf8");
  const mount = call.slice(call.indexOf("<LocationVisits"), 600 + call.indexOf("<LocationVisits"));
  for (const prop of ["projectId=", "locationId=", "locationName="]) {
    assert.ok(mount.includes(prop), `missing ${prop}`);
  }
});

test("one model carries both kinds of visit", () => {
  const schema = readFileSync(SCHEMA, "utf8");
  assert.match(schema, /enum LocationVisitType \{\s+TECH_SCOUT\s+RECCE\s+\}/);
  assert.match(schema, /model LocationVisit \{/);
  assert.match(schema, /type\s+LocationVisitType/);
});

test("the two models it replaced are gone", () => {
  // Leaving either behind would put the codebase back where it started: a
  // table nothing reads, registered for tenant scoping, looking finished.
  const schema = readFileSync(SCHEMA, "utf8");
  assert.doesNotMatch(schema, /model TechScout \{/);
  assert.doesNotMatch(schema, /model Recce \{/);
  for (const registry of ["lib/tenant-scope.ts", "lib/model-registry.ts"]) {
    const source = readFileSync(registry, "utf8");
    assert.doesNotMatch(source, /"TechScout"/, `${registry} still lists TechScout`);
    assert.doesNotMatch(source, /"Recce"/, `${registry} still lists Recce`);
    assert.match(source, /"LocationVisit"/, `${registry} is missing LocationVisit`);
  }
});

test("the four unreachable routes are gone", () => {
  for (const path of [
    "app/api/production/projects/[id]/locations/scouts/route.ts",
    "app/api/production/projects/[id]/locations/scouts/[scoutId]/route.ts",
    "app/api/production/projects/[id]/locations/recces/route.ts",
    "app/api/production/projects/[id]/locations/recces/[recceId]/route.ts",
  ]) {
    assert.equal(existsSync(path), false, `${path} still exists`);
  }
});

test("the collection can be read, which is what was missing", () => {
  // POST without GET was the reason nothing could show a booked scout.
  const source = readFileSync(COLLECTION, "utf8");
  assert.match(source, /export const GET = withTenantRoute\(GET_inner\)/);
  assert.match(source, /export const POST = withTenantRoute\(POST_inner\)/);
});

test("a visit can only be booked against a linked location", () => {
  const source = readFileSync(COLLECTION, "utf8");
  assert.match(source, /prisma\.projectLocation\.findFirst/);
  assert.match(source, /Location must be linked to this project/);
  assert.match(source, /status: 409/);
});

test("the type is validated rather than trusted", () => {
  const source = readFileSync(COLLECTION, "utf8");
  assert.match(source, /parseLocationVisitType\(body\.type\)/);
  assert.match(source, /Type must be TECH_SCOUT or RECCE/);
  const helpers = readFileSync(HELPERS, "utf8");
  assert.match(helpers, /LocationVisitType\.TECH_SCOUT/);
  assert.match(helpers, /LocationVisitType\.RECCE/);
});

test("an unparseable date is refused instead of stored", () => {
  // `new Date("nope")` is an Invalid Date, and Prisma would have taken it.
  const helpers = readFileSync(HELPERS, "utf8");
  assert.match(helpers, /Number\.isNaN\(parsed\.getTime\(\)\) \? null : parsed/);
  assert.match(readFileSync(COLLECTION, "utf8"), /a valid scheduledAt are required/);
});

test("completing a visit is reversible", () => {
  // The field is a date with no other writer, so a wrong click would stick.
  const item = readFileSync(ITEM, "utf8");
  assert.match(item, /Object\.hasOwn\(body, "completedAt"\)/);
  assert.match(item, /body\.completedAt === null/);
  assert.match(readFileSync(COMPONENT, "utf8"), /completedAt: null/);
});

test("every field PATCH accepts has a caller in the product", () => {
  // The permit defect was a PATCH that accepted fields nothing called. The
  // three below are the whole surface, and the component writes all three.
  const component = readFileSync(COMPONENT, "utf8");
  assert.match(component, /scheduledAt: e\.target\.value/);
  assert.match(component, /completedAt: todayIsoInBrowserZone\(\)/);
  assert.match(component, /notes: draft/);
});

test("removing a visit asks first and names what goes with it", () => {
  const component = readFileSync(COMPONENT, "utf8");
  assert.match(component, /useConfirmDialog/);
  assert.match(component, /Its notes go with it/);
});

test("a failed load does not read as an empty calendar", () => {
  // "No visits" is a real answer here, so a silent 500 would look like one.
  const component = readFileSync(COMPONENT, "utf8");
  assert.match(component, /LoadFailureNotice/);
  assert.match(component, /loadFailureMessage\(err, "scouts and recces"\)/);
  assert.match(component, /loaded && !loadError \? ` \(\$\{visits\.length\}\)` : ""/);
});

test("a visit date is read back in the zone it was stored in", () => {
  // The date input sends a bare YYYY-MM-DD, stored as UTC midnight. Rendering
  // that in the browser's zone shows the day before, west of Greenwich.
  assert.match(readFileSync(COMPONENT, "utf8"), /timeZone: "UTC"/);
});

test("no em dash reaches the visits copy", () => {
  assert.doesNotMatch(readFileSync(COMPONENT, "utf8"), /\u2014/);
});
