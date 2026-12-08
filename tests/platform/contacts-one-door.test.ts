import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const listClient = readFileSync("app/app/people/PeopleListClient.tsx", "utf8");
const listPage = readFileSync("app/app/people/page.tsx", "utf8");
const dialog = readFileSync("components/admin/AddContactsDialog.tsx", "utf8");

/**
 * /app/people once offered "add a contact" in four places at once: a dark
 * onboarding banner (Google + file), an Add contact button, a second file
 * import button, and two crew-form buttons. Joey's read of it, 2026-09-19:
 * "There are 1, 2, 3, 4 different areas to add contacts, and that's insane."
 *
 * Every route now lives in AddContactsDialog. This pins the invariant: the
 * list mounts the sheet and none of the individual write controls, and the
 * sheet still reaches every source it replaced.
 */

test("the contacts list mounts one add surface, not the separate controls", () => {
  assert.match(listClient, /<AddContactsDialog\b/);
  for (const control of [
    "AddPersonForm",
    "ContactUploadButton",
    "CrewFormLinkActions",
  ]) {
    assert.doesNotMatch(
      listClient,
      new RegExp(`<${control}\\b`),
      `${control} belongs inside AddContactsDialog, not on the list toolbar`,
    );
  }
  assert.doesNotMatch(listPage, /ContactSyncEmptyState/);
});

test("the add sheet still reaches every source it replaced", () => {
  assert.match(dialog, /\/api\/admin\/contacts\/sync/);
  assert.match(dialog, /\/api\/admin\/contacts\/upload/);
  assert.match(dialog, /<CrewFormLinkActions\b/);
  assert.match(dialog, /<AddPersonForm\b/);
});
