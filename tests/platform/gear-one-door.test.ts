import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/app/gear/page.tsx", "utf8");
const admin = readFileSync("components/admin/GearInventoryAdmin.tsx", "utf8");
const route = readFileSync("app/api/admin/import/[kind]/route.ts", "utf8");

/**
 * /app/gear had one "+ Add gear" button that took one item at a time, and no
 * way to bring in an inventory a producer already keeps. The button now opens
 * the shared add sheet, the same pattern as Contacts, Crew, Vendors, Locations
 * and Clients.
 */

test("the header button opens the sheet, not the single-item dialog", () => {
  assert.match(admin, /onClick=\{\(\) => setAddSheetOpen\(true\)\}/);
  assert.equal(
    (admin.match(/onClick=\{openAdd\}/g) ?? []).length,
    0,
    "the single-item form is reached through the sheet",
  );
});

test("the sheet offers the import and the single-item form", () => {
  assert.match(admin, /<AddWithImportSheet\b[\s\S]*importKind="gear"/);
  assert.match(admin, /setAddSheetOpen\(false\);\s*openAdd\(\);/);
});

test("the import row is gated the way the route is", () => {
  assert.match(page, /holdsWorkspaceAdmin\(getTenant\(\)\?\.role\)/);
  assert.match(route, /requireAdminUser\(\{ adminOnly: true \}\)/);
  assert.match(route, /kind === "gear"/);
});
