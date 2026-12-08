import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  hashMembershipInviteToken,
  mintMembershipInviteToken,
} from "../../lib/membership-invites";
import { integrationSlug, validRemoteUrl } from "../../lib/system-access";

test("membership invitation tokens persist only deterministic hashes", () => {
  const token = mintMembershipInviteToken();
  assert.match(token, /^[a-f0-9]{64}$/);
  const hash = hashMembershipInviteToken(token);
  assert.match(hash ?? "", /^[a-f0-9]{64}$/);
  assert.notEqual(hash, token);
  assert.equal(hashMembershipInviteToken("garbage"), null);
});

test("integration records accept HTTPS endpoints only and use stable slugs", () => {
  assert.equal(validRemoteUrl("https://example.com/mcp"), true);
  assert.equal(validRemoteUrl("http://example.com/mcp"), false);
  assert.equal(validRemoteUrl("file:///etc/passwd"), false);
  assert.equal(
    integrationSlug("Google Calendar · Main"),
    "google-calendar-main",
  );
});

test("module 10 schema and migration preserve tenant and identity boundaries", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const migration = readFileSync(
    "prisma/migrations/20260719000000_system_integrations_m10/migration.sql",
    "utf8",
  );
  assert.match(
    schema,
    /model MembershipInvite \{[\s\S]*tokenHash\s+String\s+@unique/,
  );
  assert.match(schema, /model TenantIntegration \{[\s\S]*tenantId\s+String/);
  assert.match(schema, /status\s+MembershipStatus\s+@default\(ACTIVE\)/);
  assert.doesNotMatch(migration, /DROP\s+(TABLE|COLUMN)/i);
  assert.match(migration, /ALTER COLUMN "ianaTimezone" SET DEFAULT 'UTC'/);
  assert.match(migration, /MembershipInvite_tenantId_email_live_key/);
});

test("workspace access never mutates or deletes global identities", () => {
  const users = readFileSync("app/api/system/users/[id]/route.ts", "utf8");
  const list = readFileSync("app/api/system/users/route.ts", "utf8");
  assert.doesNotMatch(users, /authUser\.(update|delete)/);
  assert.doesNotMatch(list, /passwordHash|tokenVersion/);
  assert.match(users, /last owner cannot be (demoted|removed)/i);
});

test("named customer OAuth is operational while generic endpoint tests stay parked", () => {
  const testRoute = readFileSync(
    "app/api/system/integrations/[id]/test/route.ts",
    "utf8",
  );
  const disconnectRoute = readFileSync(
    "app/api/system/integrations/[id]/route.ts",
    "utf8",
  );
  const startRoute = readFileSync(
    "app/api/admin/integrations/mcp/[id]/oauth/start/route.ts",
    "utf8",
  );
  const callbackRoute = readFileSync(
    "app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts",
    "utf8",
  );
  assert.match(testRoute, /status: 501/);
  assert.match(startRoute, /buildAuthorizeSearchParams/);
  assert.doesNotMatch(startRoute, /status: 501/);
  assert.match(callbackRoute, /validateOAuthState/);
  assert.match(callbackRoute, /upsertOAuthIntegration/);
  assert.match(disconnectRoute, /isCustomerIntegrationId/);
});

test("suspended memberships are rejected at login and on every request", () => {
  assert.match(readFileSync("lib/auth-login.ts", "utf8"), /status: "ACTIVE"/);
  assert.match(readFileSync("lib/app-auth.ts", "utf8"), /status: "ACTIVE"/);
});

test("seat admission and owner changes are serializable", () => {
  const invites = readFileSync("app/api/system/invites/route.ts", "utf8");
  const users = readFileSync("app/api/system/users/[id]/route.ts", "utf8");
  const accept = readFileSync(
    "app/api/auth/invites/[token]/accept/route.ts",
    "utf8",
  );
  assert.match(invites, /isolationLevel: "Serializable"/);
  assert.match(users, /reactivatesBillable/);
  assert.match(users, /isolationLevel: "Serializable"/);
  assert.match(accept, /tenantContextFromSession\(session\)/);
});

test("multi-workspace accounts have a validated switch path", () => {
  const route = readFileSync("app/api/auth/workspaces/switch/route.ts", "utf8");
  assert.match(route, /findActiveWorkspaces/);
  assert.match(route, /tenantContextFromSession\(session\)/);
  // Sessions are minted through the registry now, so switching workspaces
  // creates a revocable row in the destination and retires the one it leaves.
  assert.match(route, /issueSession/);
  assert.match(route, /revokeSession/);
});
