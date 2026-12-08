/**
 * Live 2026-09-23: "Draft in Email" vanished when the estimate had no contact
 * with an email, so nobody learned it existed, and the two send buttons did
 * not say which one mails from the app and which opens your own mail app.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");

test("the mail-app draft button renders without a contact and explains itself", () => {
  assert.match(source, /\{estimateId && \(\s*<button\s*onClick=\{handleDraftInEmail\}/);
  assert.match(source, /disabled=\{saving \|\| sending \|\| !selectedContact\?\.email\}/);
  assert.match(source, /"Link a Contact to Draft"/);
  assert.match(source, /"Draft in My Mail App"/);
});

test("the in-app send button says it mails from Production Engine", () => {
  assert.match(source, /: "Email from Production Engine"\}/);
  assert.doesNotMatch(source, /"Send to Client"/);
  assert.doesNotMatch(source, /Draft in Email\s*<\/button>/);
});
