import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("Locations restores the donor intelligence library and scout controls", () => {
  const page = read("app/app/locations/page.tsx");
  const client = read("app/app/locations/LocationListingsPageClient.tsx");
  for (const marker of [
    "Locations",
    "Scout Candidates",
    "Fit Review",
    "Featured / Shortlisted / Best Match",
    "LocationMap",
    // The commercial film / photo scout toggles. The columns themselves now
    // live in the server query (the client never receives a listing row), so
    // the control is asserted here and the column below.
    "Commercial film confirmed",
    "Commercial photo confirmed",
    "filmOnly",
    "photoOnly",
  ]) assert.ok(client.includes(marker), `missing ${marker}`);
  for (const column of ["commercialFilmAllowed", "commercialPhotoAllowed"]) {
    assert.ok(page.includes(column), `missing ${column}`);
  }
  assert.match(page, /runPageInTenantScope/);
  assert.match(page, /homeMarket/);
  assert.match(page, /resolveHybrid/);
  assert.doesNotMatch(client, /["'`]\/admin\//);
});

test("Location detail restores the donor scout read and operating facts", () => {
  const detail = read("app/app/locations/[id]/page.tsx");
  for (const marker of [
    "Fit",
    "Scout Operations",
    "Description",
    "Visual Reference",
    "Location Details",
    "How to Book",
    "Source Details",
  ]) assert.ok(detail.includes(marker), `missing ${marker}`);
  assert.match(detail, /runPageInTenantScope/);
  assert.match(detail, /resolveHybrid/);
  assert.doesNotMatch(detail, /["'`]\/admin\//);
});

test("LocationListing persistence carries the donor intelligence fields", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read(
    "prisma/migrations/20260729000000_location_intelligence_parity/migration.sql",
  );
  for (const field of [
    "commercialFilmAllowed",
    "commercialPhotoAllowed",
    "hourlyCents",
    "dailyCents",
    "images",
    "squareFeet",
    "hostCompany",
    "coordinatePrecision",
  ]) {
    assert.match(schema, new RegExp(field));
    assert.match(migration, new RegExp(field));
  }
});
