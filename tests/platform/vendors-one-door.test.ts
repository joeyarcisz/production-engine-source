import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/app/vendors/page.tsx", "utf8");
const button = readFileSync("components/admin/AddVendorsButton.tsx", "utf8");
const sheet = readFileSync("components/admin/AddWithImportSheet.tsx", "utf8");

/**
 * The Vendors half of the one-door cleanup (#576 Contacts, #579 Crew). The
 * page carried "New vendor" in up to three places, all leading to the same
 * one-at-a-time form, while the spreadsheet importer that brings in a whole
 * vendor list sat under System > Import where nobody on this page would look.
 */

test("the vendors page has one add control on a populated list", () => {
  assert.match(page, /<AddVendorsButton\b/);
  // The zero-vendor empty state keeps its direct link on purpose
  // (vendor-chain-first-run.test.ts). Nothing else may link to the form.
  const links = page.match(/href="\/app\/vendors\/new"/g) ?? [];
  assert.equal(links.length, 1, "only the zero-vendor empty state links straight to the form");
  assert.doesNotMatch(page, />\s*New vendor\s*</);
});

test("the add sheet offers the list import only to someone the route accepts", () => {
  assert.match(button, /<AddWithImportSheet\b[\s\S]*importKind="vendors"/);
  assert.match(button, /href="\/app\/vendors\/new"/);
  assert.match(sheet, /<BulkImportCard\b/);
  assert.match(sheet, /canImport \? \(/);
  assert.match(page, /holdsWorkspaceAdmin\(getTenant\(\)\?\.role\)/);
});
