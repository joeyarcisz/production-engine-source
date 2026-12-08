import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { OPEN_OR_CLOSED_PROJECT_WHERE } from "../../lib/project-phase";

const read = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("global Traffic restores dashboard, versions, QC, and rights queues", () => {
  const dashboard = read("app/app/traffic/page.tsx");
  const versions = read("app/app/traffic/versions/page.tsx");
  const qc = read("app/app/traffic/qc/page.tsx");
  const rights = read("app/app/traffic/rights/page.tsx");
  for (const label of [
    "Total versions",
    "Open QC passes",
    "Rights expiring 30d",
    "Deliveries last 7d",
    "Recent deliveries",
    "Upcoming rights expirations",
  ])
    assert.match(dashboard, new RegExp(label));
  assert.match(versions, /Versions across active projects/);
  assert.match(qc, /Open and failed QC passes/);
  assert.match(rights, /Rights expirations next 90 days/);
});

test("all global traffic reads are tenant scoped and exclude archived projects", () => {
  for (const path of [
    "app/app/traffic/page.tsx",
    "app/app/traffic/versions/page.tsx",
    "app/app/traffic/qc/page.tsx",
    "app/app/traffic/rights/page.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /runPageInTenantScope/);
    // Rights reads keep closed jobs through OPEN_OR_CLOSED_PROJECT_WHERE: a
    // job closed through Wrap still has usage windows running out.
    assert.match(source, /deletedAt: null|OPEN_OR_CLOSED_PROJECT_WHERE/);
  }
});

test("the closed-job filter still leaves out projects moved to Deleted", () => {
  // Close project stamps deletedAt, so a closed job is kept by its phase. A
  // project trashed from the Projects list has deletedAt and no closed
  // phase, so neither branch lets it back in.
  assert.deepEqual(OPEN_OR_CLOSED_PROJECT_WHERE, {
    OR: [{ deletedAt: null }, { phase: "closed" }],
  });
});

test("traffic persistence models remain tenant scoped", () => {
  const schema = read("prisma/schema.prisma");
  for (const model of [
    "VersionVariant",
    "TrafficPackage",
    "QCPass",
    "DeliveryReceipt",
    "RightsWindow",
    "ExpirationEvent",
  ]) {
    assert.match(
      schema,
      new RegExp(`model ${model} \\{[\\s\\S]*?tenantId\\s+String`),
    );
  }
});
