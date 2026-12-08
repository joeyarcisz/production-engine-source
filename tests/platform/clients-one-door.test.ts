import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/app/clients/page.tsx", "utf8");
const panel = readFileSync("app/app/clients/ClientsAddPanel.tsx", "utf8");
const route = readFileSync("app/api/admin/import/[kind]/route.ts", "utf8");

/**
 * /app/clients offered one name field under the list and no way to bring in
 * an existing client book. Every route in now lives behind one "Add clients"
 * button, the same pattern as Contacts, Crew, Vendors and Locations.
 */

test("the clients page mounts one add surface", () => {
  assert.match(page, /<ClientsAddPanel\b/);
  assert.doesNotMatch(page, /<NewClientForm\b/, "the name form belongs to ClientsAddPanel");
});

test("the add sheet offers the import and the single-client form", () => {
  assert.match(panel, /<AddWithImportSheet\b[\s\S]*importKind="clients"/);
  assert.match(panel, /<NewClientForm\b/);
});

test("the import row is gated the way the route is", () => {
  assert.match(page, /holdsWorkspaceAdmin\(page\.ctx\.role\)/);
  assert.match(route, /requireAdminUser\(\{ adminOnly: true \}\)/);
  assert.match(route, /kind === "clients"/);
});
