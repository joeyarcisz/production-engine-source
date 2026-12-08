import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const rosterClient = readFileSync("app/app/crew/CrewPageClient.tsx", "utf8");
const rosterPage = readFileSync("app/app/crew/page.tsx", "utf8");
const dialog = readFileSync("components/admin/AddCrewDialog.tsx", "utf8");

/**
 * The Crew roster's half of the Contacts one-door cleanup (#576). The roster
 * offered one route in, a full-page form for one person, while the crew form
 * link lived on Contacts. Every route that ends on the roster now sits in one
 * Add crew sheet.
 *
 * A file import is deliberately NOT one of them: /api/admin/contacts/upload
 * creates people with no role, so nothing it brings in would show on this
 * list. If that ever changes, add the row and drop the last assertion.
 */

test("the crew roster opens one add sheet from its header", () => {
  assert.match(rosterClient, /<AddCrewDialog\b/);
  assert.doesNotMatch(rosterClient, /href="\/app\/crew\/new"/);
  assert.match(rosterPage, /crewFormSlug=/);
});

test("the add crew sheet reaches every route that ends on the roster", () => {
  assert.match(dialog, /<CrewFormLinkActions\b/);
  assert.match(dialog, /href="\/app\/crew\/new"/);
  assert.match(dialog, /href="\/app\/people"/);
  assert.doesNotMatch(dialog, /contacts\/upload|contacts\/sync/);
});
