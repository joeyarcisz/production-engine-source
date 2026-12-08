import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

type AdminParityEntry = {
  category: string;
  relation: string;
  disposition: string;
  sourcePath: string | null;
  targetPath: string | null;
};

test("every frozen donor admin page has one truthful disposition", () => {
  const manifest = readFileSync(
    "docs/build-package-v2/DONOR-ADMIN-PAGE-MANIFEST.txt",
    "utf8",
  );
  const paths = manifest
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.endsWith("page.tsx"));

  assert.equal(paths.length, 165, "donor page inventory changed unexpectedly");
  assert.equal(new Set(paths).size, paths.length, "manifest contains duplicates");

  const parity = JSON.parse(
    readFileSync("docs/parity/tenant-ready-saas-manifest.json", "utf8"),
  ) as { entries: AdminParityEntry[] };
  const donorRows = parity.entries.filter(
    (entry) =>
      entry.category === "admin-route" && entry.relation !== "target-only",
  );
  assert.equal(donorRows.length, 165);
  assert.deepEqual(
    donorRows
      .map((entry) => entry.sourcePath?.slice("app/admin/".length))
      .sort(),
    [...paths].sort(),
    "text inventory and generated donor inventory must agree",
  );

  const missingRepresented = donorRows.filter(
    (entry) => entry.targetPath && !existsSync(entry.targetPath),
  );
  assert.deepEqual(
    missingRepresented,
    [],
    "a represented donor page is missing from the target worktree",
  );

  const blocked = donorRows
    .filter((entry) => !entry.targetPath)
    .map((entry) => entry.sourcePath);
  // The seven rentals rows are an owner decision, not a gap: renting gear out
  // does not belong in Production Engine. The owned gear list is the only part
  // that survives, at app/app/gear.
  assert.deepEqual(blocked, [
    "app/admin/pipeline/sales-actions/page.tsx",
    "app/admin/project-engine/sales-force/page.tsx",
    "app/admin/rentals/categories/page.tsx",
    "app/admin/rentals/quotes/[id]/page.tsx",
    "app/admin/rentals/quotes/new/page.tsx",
    "app/admin/rentals/quotes/page.tsx",
    "app/admin/rentals/renters/[id]/page.tsx",
    "app/admin/rentals/renters/page.tsx",
    "app/admin/rentals/shipping/page.tsx",
  ]);
  assert.ok(
    donorRows
      .filter((entry) => !entry.targetPath)
      .every((entry) => entry.disposition === "blocked"),
    "source-only admin pages must be explicitly blocked",
  );
});
