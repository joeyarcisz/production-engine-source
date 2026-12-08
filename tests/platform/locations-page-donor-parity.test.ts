import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/app/locations/page.tsx", "utf8");

test("Locations mounts the scout library above the operational directory", () => {
  // Two models share this route. `Location` is what Bookings, CallSheets,
  // Holds, LocationAgreements and ScheduleDays key off, and the producer
  // creates it. `LocationListing` is the scraped marketplace library, which
  // only an ingest job writes. Rendering the library alone made every location
  // the producer created invisible.
  assert.match(page, /LocationDirectoryPanel/);
  assert.match(page, /listLocations/);
  assert.match(page, /LocationListingsPageClient/);
  // An empty marketplace browser is filters and facets over nothing, so the
  // scout is gated on the tenant actually having listings.
  assert.match(page, /listings\.length > 0/);
  assert.match(page, /resolveHybrid/);
  assert.match(page, /runPageInTenantScope/);
});
