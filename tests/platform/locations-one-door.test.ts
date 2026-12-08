import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync("app/app/locations/LocationDirectoryPanel.tsx", "utf8");
const page = readFileSync("app/app/locations/page.tsx", "utf8");

/**
 * The Locations half of the one-door cleanup (#576 Contacts, #579 Crew, then
 * Vendors). The directory offered one route in, a form for one location,
 * while the spreadsheet importer that brings in a whole list sat under
 * System > Import where nobody on this page would look.
 */

test("the location directory opens one add sheet that holds every route in", () => {
  assert.match(panel, /<AddWithImportSheet\b[\s\S]*importKind="locations"/);
  assert.match(panel, />\s*Add locations\s*</);
  // The panel's own form is still the type-one-in route, opened from the sheet.
  assert.match(panel, /setAddOpen\(false\);\s*setOpen\(true\);/);
  assert.match(panel, /href="\/app\/production\/projects"/);
});

test("the list import is offered only to someone the route accepts", () => {
  assert.match(page, /canImport=\{holdsWorkspaceAdmin\(getTenant\(\)\?\.role\)\}/);
});
