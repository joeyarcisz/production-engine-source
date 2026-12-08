import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file: string) => readFileSync(file, "utf8");
const schema = read("prisma/schema.prisma");
const vendor = schema.slice(
  schema.indexOf("model Vendor {"),
  schema.indexOf("model Location {"),
);

test("Vendor stores GLM's intelligence profile inside tenant ownership", () => {
  for (const field of [
    "address",
    "city",
    "website",
    "hours",
    "externalId",
    "branchName",
    "state",
    "serviceLanePrimary",
    "serviceLaneSecondary",
    "coverageType",
    "pricingVisibility",
    "pricingUrl",
    "contactUrl",
    "bookingChannelType",
    "preferredBidEntryPath",
    "proofOfCommercialFocus",
    "aliases",
    "rankingScore",
    "sourceReference",
    "sourceUrl",
    "sourceAccessedOn",
  ]) {
    assert.match(vendor, new RegExp(`\\b${field}\\s+`), field);
  }
  assert.match(vendor, /@@unique\(\[tenantId, externalId\]\)/);
});

test("Vendor collection API restores GLM search and ranking", () => {
  const route = read("app/api/vendors/route.ts");
  assert.match(route, /searchParams\.get\("q"\)/);
  assert.match(route, /const MAX_TAKE = 200/);
  assert.match(route, /serviceLanePrimary/);
  assert.match(route, /aliases: \{ has:/);
  assert.match(route, /\{ preferred: "desc" \}/);
  assert.match(route, /rankingScore/);
  assert.doesNotMatch(route, /listVendors/);
});

test("Vendor directory restores GLM search, ranking, and empty-state behavior", () => {
  const page = read("app/app/vendors/page.tsx");
  for (const field of ["city", "state", "serviceLanePrimary", "aliases"]) {
    assert.match(page, new RegExp(`\\b${field}:`), field);
  }
  assert.match(page, /rankingScore: \{ sort: "desc", nulls: "last" \}/);
  // The page orders categories by sortOrder with `name` as a tiebreaker, so
  // two categories sharing a sortOrder do not come back in a different order
  // each read. Pin the ranking, not the literal one-key shape.
  assert.match(page, /orderBy: \[\{ sortOrder: "asc" \}/);
  assert.match(page, /shouldRenderQueueMetrics\(total\)/);
  // Two distinct empty states, because they are two different situations: a
  // search that found nothing is not a workspace with no vendors, and telling
  // a producer the second when the first is true sends them to add a vendor
  // they already have.
  assert.match(page, /No vendor matches this search\./);
  assert.match(page, /No vendors yet\./);
  // `totalUnfiltered` is what lets the search-miss state say "you have N
  // vendors on file, none of them match" instead of "no vendors yet", so it is
  // required here rather than banned.
  assert.match(page, /totalUnfiltered/);

  const category = schema.slice(
    schema.indexOf("model VendorCategory {"),
    schema.indexOf("model VendorQuote {"),
  );
  assert.match(category, /sortOrder\s+Int\s+@default\(0\)/);
  assert.match(category, /@@index\(\[tenantId, sortOrder\]\)/);
});

test("Vendor detail API accepts the donor profile fields", () => {
  const route = read("app/api/vendors/[id]/route.ts");
  for (const field of ["website", "address", "city", "hours", "preferred"]) {
    assert.match(route, new RegExp(`${field}: z\\.`), field);
  }
});

test("Vendor detail keeps all three GLM memory streams reachable", () => {
  const page = read("app/app/vendors/[id]/page.tsx");
  assert.match(page, /const MEMORY_PAGE_SIZE = 10/);
  for (const stream of ["quote", "commitment", "invoice"]) {
    const pageName = `${stream}Page`;
    const pagesName = `${stream}Pages`;
    assert.match(
      page,
      new RegExp(`clampPage\\(sp\\.${pageName}, ${pagesName}\\)`),
    );
    assert.match(page, new RegExp(`pageParam="${pageName}"`));
  }
  assert.match(page, /skip: \(quotePage - 1\) \* MEMORY_PAGE_SIZE/);
  assert.match(page, /skip: \(commitmentPage - 1\) \* MEMORY_PAGE_SIZE/);
  assert.match(page, /skip: \(invoicePage - 1\) \* MEMORY_PAGE_SIZE/);
  assert.doesNotMatch(page, /emptyDetail=/);
});
