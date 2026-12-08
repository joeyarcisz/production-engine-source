import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildAuthorizeSearchParams } from "../../lib/integrations/oauth";
import {
  googleGrantOutcome,
  googleSignInProvider,
  normalizePickedDriveItems,
  resolveOAuthFlowProvider,
} from "../../lib/integrations/google-signin";
import { driveAccessNote } from "../../lib/integrations/assistant-tools";

const read = (path: string) => readFileSync(path, "utf8");

const CONTACTS = "https://www.googleapis.com/auth/contacts.readonly";
const DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";
const DRIVE_READONLY = "https://www.googleapis.com/auth/drive.readonly";
const EVENTS = "https://www.googleapis.com/auth/calendar.events";

test("one Google consent requests selected-file access for Drive and Sheets, never broad scopes", () => {
  const provider = googleSignInProvider();
  assert.equal(provider.id, "google");
  assert.deepEqual(
    [...provider.scopes].sort(),
    ["email", "openid", CONTACTS, EVENTS, DRIVE_FILE].sort(),
  );
  const params = buildAuthorizeSearchParams({
    provider,
    clientId: "client",
    redirectUri: "https://production-engine.com/api/admin/integrations/mcp/google/oauth/callback",
    state: "s",
  });
  assert.equal(params.get("include_granted_scopes"), "true");
  assert.equal(params.get("access_type"), "offline");
  assert.doesNotMatch(params.get("scope") ?? "", /drive\.readonly|auth\/calendar(\s|$)|auth\/spreadsheets/);
});

test("every Google door resolves to the combined sign-in", () => {
  for (const id of ["google", "google_people", "google_drive", "google_calendar", "google_sheets"]) {
    assert.equal(resolveOAuthFlowProvider(id)?.id, "google", id);
  }
  assert.equal(resolveOAuthFlowProvider("vimeo")?.id, "vimeo");
  assert.equal(resolveOAuthFlowProvider("nope"), null);
});

test("a partial grant connects only the rows Google allowed, with a plain reason", () => {
  const outcome = googleGrantOutcome(["openid", "email", CONTACTS, EVENTS]);
  const byId = Object.fromEntries(outcome.map((grant) => [grant.providerId, grant]));
  assert.equal(byId.google_people.granted, true);
  assert.equal(byId.google_calendar.granted, true);
  assert.equal(byId.google_drive.granted, false);
  assert.match(
    (byId.google_drive as { reason: string }).reason,
    /Drive access was not allowed/,
  );
  assert.ok(googleGrantOutcome([]).every((grant) => !grant.granted));
});

test("an older drive.readonly grant remains recognized", () => {
  const outcome = googleGrantOutcome([DRIVE_READONLY]);
  assert.equal(
    outcome.find((grant) => grant.providerId === "google_drive")?.granted,
    true,
  );
});

test("picked items are validated before they reach metadata or a Drive query", () => {
  const items = normalizePickedDriveItems([
    { id: "abc_123-X", name: "Treatment", mimeType: "application/pdf" },
    { id: "folder1", name: "Brand", mimeType: "application/vnd.google-apps.folder" },
    { id: "bad' or 1=1", name: "x", mimeType: "text/plain" },
    { id: "abc_123-X", name: "dup", mimeType: "application/pdf" },
    "junk",
  ]);
  assert.deepEqual(
    items.map((item) => [item.id, item.isFolder]),
    [
      ["abc_123-X", false],
      ["folder1", true],
    ],
  );
});

test("Drive search tells the truth about what drive.file can see", () => {
  assert.equal(
    driveAccessNote({ limited: false, picked: [], found: 0, folderChildrenFound: null }),
    null,
  );
  assert.match(
    driveAccessNote({ limited: true, picked: [], found: 0, folderChildrenFound: null }) ?? "",
    /none have been chosen yet/,
  );
  const folder = normalizePickedDriveItems([
    { id: "f1", name: "Brand", mimeType: "application/vnd.google-apps.folder" },
  ]);
  assert.match(
    driveAccessNote({ limited: true, picked: folder, found: 0, folderChildrenFound: 0 }) ?? "",
    /did not show any files inside the chosen folders \(Brand\)/,
  );
});

test("the callback writes every granted Google row and marks the rest not granted", () => {
  const callback = read("app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts");
  assert.match(callback, /googleGrantOutcome\(grantedScopes\)/);
  assert.match(callback, /markIntegrationNotGranted\(/);
  assert.doesNotMatch(callback, /console\.log/);
});

test("disconnecting one Google row disconnects Google", () => {
  const connection = read("lib/integrations/connection.ts");
  assert.match(
    connection,
    /isGoogleProviderId\(providerId\)\s*\?\s*\[\.\.\.GOOGLE_PROVIDER_IDS\]/,
  );
});

test("the picker token route is admin only, Drive only and never cached", () => {
  const route = read("app/api/system/integrations/[id]/picker/route.ts");
  assert.match(route, /requireSystemAdmin\(\)/);
  assert.match(route, /id === "google_drive"/);
  assert.match(route, /no-store/);
  assert.doesNotMatch(route, /refreshToken/);
});

test("the workspace CSP allows the Picker's two Google origins and nothing wider", () => {
  const proxy = read("proxy.ts");
  const workspace = proxy.slice(proxy.indexOf("function buildWorkspaceCsp"));
  assert.match(workspace, /"script-src",[\s\S]*?"https:\/\/apis\.google\.com"/);
  assert.match(workspace, /"frame-src",[\s\S]*?"https:\/\/docs\.google\.com"/);
  assert.doesNotMatch(proxy, /https:\/\/\*\.google\.com/);
});
