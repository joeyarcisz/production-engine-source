/**
 * Locations must surface the OPERATIONAL `Location` record, not only the
 * imported `LocationListing` marketplace library.
 *
 * These assertions fail on the pre-fix tree, where app/app/locations/page.tsx
 * queried prisma.locationListing alone (rendering an empty library while five
 * enabled Location rows existed) and the detail route resolved listings only,
 * so /app/locations/<locationId> returned 404.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("the locations list renders operational Location records", () => {
  const page = read("app/app/locations/page.tsx");
  assert.match(
    page,
    /listLocations/,
    "list page must read the operational Location table",
  );
  assert.match(
    page,
    /LocationDirectoryPanel/,
    "list page must render the operational directory",
  );
  assert.match(page, /runPageInTenantScope/);
});

test("the locations list offers a create control", () => {
  const panel = read("app/app/locations/LocationDirectoryPanel.tsx");
  assert.match(panel, /New location/, "no create control for a producer");
  assert.match(
    panel,
    /"\/api\/production\/locations"/,
    "create must post to the operational locations API",
  );
  assert.match(panel, /method: "POST"/);
  assert.match(
    panel,
    /router\.refresh\(\)/,
    "a new location must appear immediately",
  );
});

test("the create form converts dollars to cents exactly once", () => {
  const api = read("app/api/production/locations/route.ts");
  assert.match(api, /Math\.round\(dollars \* 100\)/);
  const panel = read("app/app/locations/LocationDirectoryPanel.tsx");
  assert.doesNotMatch(
    panel,
    /\* 100|\/ 100/,
    "the client must send dollars and never do its own cents math",
  );
});

test("the detail route resolves the operational Location first", () => {
  const detail = read("app/app/locations/[id]/page.tsx");
  assert.match(
    detail,
    /prisma\.location\.findFirst/,
    "detail must resolve a Location record, tenant-scoped via findFirst",
  );
  assert.doesNotMatch(
    detail,
    /prisma\.location\.findUnique/,
    "scoped bare-id lookups must not use findUnique",
  );
  assert.match(detail, /LocationRecordDetail/);
  assert.match(detail, /runPageInTenantScope/);
});

test("the operational detail view reads location cents through the shared formatter", () => {
  const view = read("app/app/locations/[id]/LocationRecordDetail.tsx");
  assert.match(view, /formatMoneyCents\(location\.dayRateCents\)/);
  assert.doesNotMatch(view, /dayRateCents\s*\/\s*100/);
});
