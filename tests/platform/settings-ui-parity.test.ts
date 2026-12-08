import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
/** Source with comments removed, for assertions about what the code does. */
const code = (file: string) =>
  read(file)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

test("settings renders the donor operating sections instead of redirecting", () => {
  const page = read("app/app/settings/page.tsx");
  assert.doesNotMatch(page, /redirect\("\/app\/system\/workspace"\)/);
  for (const component of ["BurdenSettings", "McpIntegrationsCard"]) {
    assert.match(page, new RegExp(component));
    assert.match(read(`components/admin/${component}.tsx`), /dashboard-card|border-card-border/);
  }
  assert.doesNotMatch(page, /BrandingSettings/);
  assert.match(page, /href="\/app\/system\/workspace"/);
  assert.match(page, /Manage company profile/);
  assert.match(page, /AdminPaperPage/);
});

/**
 * The donor's QuickBooks panel is still in the product, on the page that can
 * connect it.
 *
 * GLM Admin is single-tenant, so an accounting card on its settings page is
 * correct there: the operator IS the owner. Cloned into multi-tenant PE, the
 * card kept the settings page and got wrapped in isPlatformOwner, an env
 * allowlist of AuthUser ids no customer is on. That turned a workspace-owner
 * control into platform staff furniture over a row (@@unique([tenantId])) the
 * workspace owns, while /app/system/integrations grew a second QuickBooks
 * control for the audience the routes actually serve.
 *
 * Two panels over one row is what #423 cost: Money told every workspace to
 * connect QuickBooks and linked to the copy they cannot see. The panels had
 * already drifted, too. /api/admin/quickbooks/callback redirects to the
 * integrations page on success and on failure, and has never pointed at
 * /app/settings, so the ?qb= flash the settings card rendered could not fire
 * on the page it was on.
 */
test("QuickBooks has exactly one home, and it is the page that can connect it", () => {
  // Comment-stripped: the settings page carries a note saying where the panel
  // went, and that note must not read as the panel still being there.
  const settings = code("app/app/settings/page.tsx");
  const integrations = code("app/app/system/integrations/page.tsx");

  for (const gone of [
    /QuickBooks/,
    /quickBooksConnection/,
    /isPlatformOwner/,
    /refreshAccessToken/,
  ]) {
    assert.doesNotMatch(settings, gone, `${gone} is back on Plan & Billing`);
  }

  assert.match(integrations, /QuickBooksConnectionDetail/);
  assert.match(integrations, /QBSyncDashboard/);
  assert.match(integrations, /requireSystemPageAdmin/);
  // Nested async server component: the page scope has unwound by the time it
  // renders, so it re-enters (scripts/check-tenancy.mjs H4).
  assert.match(integrations, /withTenant\(ctx/);
  // In-page boundary only. A route-level loading.tsx would flush a 200 over a
  // page that can still fail (authenticated-status-honesty.test.ts).
  assert.ok(
    !existsSync(path.join(ROOT, "app/app/system/integrations/loading.tsx")),
  );
});

/**
 * The connect button and the detail panel now share a page, so the detail must
 * not grow a second copy of either action. The one exception is the expired
 * refresh token, where the row above is showing Sync and Disconnect because
 * the stored row still says connected, and nothing else can re-authorize.
 */
test("the QuickBooks detail does not duplicate the row's own connect and disconnect", () => {
  const detail = code("components/system/QuickBooksConnectionDetail.tsx");
  const manager = code("components/system/IntegrationsManager.tsx");

  assert.match(manager, /\/api\/admin\/quickbooks\/connect/);
  assert.match(manager, /\/api\/admin\/quickbooks\/disconnect/);

  assert.doesNotMatch(detail, /\/api\/admin\/quickbooks\/disconnect/);
  assert.doesNotMatch(detail, /Connect to QuickBooks/);
  const connectCalls = [
    ...detail.matchAll(/fetch\(\s*"\/api\/admin\/quickbooks\/connect"/g),
  ];
  assert.equal(connectCalls.length, 1, "only the reconnect recovery may connect");
  assert.match(detail, /Reconnect/);
});

test("settings mutations remain admin-only and tenant scoped", () => {
  for (const route of [
    "app/api/admin/burden-profile/route.ts",
    "app/api/admin/integrations/mcp/route.ts",
    "app/api/admin/integrations/mcp/[id]/route.ts",
    "app/api/admin/integrations/mcp/[id]/test/route.ts",
  ]) {
    const source = read(route);
    assert.match(source, /requireSystemAdmin/);
    assert.match(source, /withTenantRoute/);
  }

  const legacyBranding = read("app/api/admin/tenant/branding/route.ts");
  assert.match(legacyBranding, /requireAdminUser/);
  assert.match(legacyBranding, /withTenantRoute/);
  assert.match(legacyBranding, /export const GET/);
  assert.doesNotMatch(legacyBranding, /export const PATCH/);
});

test("generic connection tests stay parked while named OAuth providers connect", () => {
  const testRoute = read("app/api/admin/integrations/mcp/[id]/test/route.ts");
  const oauthStart = read("app/api/admin/integrations/mcp/[id]/oauth/start/route.ts");
  const oauthCallback = read("app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts");
  assert.match(testRoute, /status: 501/);
  // Google rows resolve to the one combined Google sign-in; every other
  // provider still comes straight from the catalog.
  assert.match(oauthStart, /resolveOAuthFlowProvider/);
  assert.match(
    read("lib/integrations/google-signin.ts"),
    /return getOAuthIntegrationProvider\(id\);/,
  );
  assert.match(oauthStart, /buildAuthorizeSearchParams/);
  assert.doesNotMatch(oauthStart, /status: 501/);
  assert.match(oauthCallback, /validateOAuthState/);
  assert.match(oauthCallback, /upsertOAuthIntegration/);
});
