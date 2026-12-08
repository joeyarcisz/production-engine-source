/**
 * Every planning surface routes its GearItem filters through one builder.
 *
 * `GearItem.active` used to answer "does this appear on the public rentals
 * site". Rentals is gone, so `active` now just means "the producer still
 * uses this gear". The builder exists so the category and search filters
 * live in one place instead of being retyped at each call site.
 *
 * Donor: GLM Admin adc25ca2, which introduced a shared where-builder for the
 * same reason: the filter had been retyped at each call site, so removing it
 * once removed it nowhere.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { buildAdminInventoryWhere } from "../../lib/admin-inventory-scope";

const REPO_ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), "utf8");

/** The planning surfaces that must share the builder. */
const PLANNING_SURFACES = [
  "app/api/estimates/catalog/route.ts",
  "lib/gear-inventory-match.ts",
  "lib/project-assistant-tools.ts",
];

describe("the shared where-builder", () => {
  test("builds the expected clause for each filter", () => {
    for (const filter of [
      {},
      { search: "alexa" },
      { category: "camera" },
      { categoryName: "camera" },
      { requirePricedDaily: true },
      { search: "alexa", category: "camera", requirePricedDaily: true },
    ]) {
      const where = buildAdminInventoryWhere(filter);
      assert.ok(
        !("active" in where),
        `buildAdminInventoryWhere(${JSON.stringify(filter)}) unexpectedly set active`,
      );
    }
  });

  test("an empty filter is an empty where: everything the workspace owns", () => {
    assert.deepEqual(buildAdminInventoryWhere(), {});
    assert.deepEqual(buildAdminInventoryWhere({}), {});
  });

  test("the producer's own filters still narrow", () => {
    assert.deepEqual(buildAdminInventoryWhere({ category: "camera" }), {
      category: "camera",
    });
    assert.deepEqual(
      buildAdminInventoryWhere({ categoryName: "cam" }),
      { category: { contains: "cam", mode: "insensitive" } },
    );
    assert.deepEqual(buildAdminInventoryWhere({ requirePricedDaily: true }), {
      dailyRateCents: { not: null },
    });
    const searched = buildAdminInventoryWhere({ search: "alexa" });
    assert.equal(searched.OR?.length, 3, "search covers name, SKU and category");
  });
});

describe("the planning surfaces use it", () => {
  test("each one goes through the shared builder rather than its own object", () => {
    for (const file of PLANNING_SURFACES) {
      assert.match(
        read(file),
        /buildAdminInventoryWhere\(/,
        `${file} must build its inventory scope through lib/admin-inventory-scope.ts`,
      );
    }
  });

  test("the estimate catalog still requires a priced item", () => {
    // The one filter that surface needs on top of the shared scope: it has
    // to put a rate on the line.
    assert.match(
      read("app/api/estimates/catalog/route.ts"),
      /buildAdminInventoryWhere\(\{\s*requirePricedDaily:\s*true\s*\}\)/,
    );
  });
});
