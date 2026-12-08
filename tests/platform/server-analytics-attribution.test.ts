/** Workspace attribution retains only native opaque IDs. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { trackServerEvent } from "../../lib/server-analytics";
import { runWithTenant } from "../../lib/tenant-context";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

type Captured = Record<string, unknown>;

/** Run `fn` with analytics enabled and a stubbed fetch, return the payloads. */
function captureEvents(fn: () => void): Captured[] {
  const previousFetch = globalThis.fetch;
  const previousEnv = process.env.VERCEL_ENV;
  const previousKey = process.env.POSTHOG_KEY;
  const sent: Captured[] = [];

  process.env.VERCEL_ENV = "production";
  process.env.POSTHOG_KEY = "phc_test";
  globalThis.fetch = (async (_url: unknown, init: { body?: string } = {}) => {
    if (init.body) sent.push(JSON.parse(init.body) as Captured);
    return { ok: true };
  }) as unknown as typeof fetch;

  try {
    fn();
  } finally {
    globalThis.fetch = previousFetch;
    if (previousEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousEnv;
    if (previousKey === undefined) delete process.env.POSTHOG_KEY;
    else process.env.POSTHOG_KEY = previousKey;
  }
  return sent;
}

function propertiesOf(payload: Captured): Record<string, unknown> {
  return payload.properties as Record<string, unknown>;
}

test("a server event inside a tenant scope carries the workspace", () => {
  const [payload] = captureEvents(() => {
    runWithTenant(
      {
        tenantId: "cm00000000000000000000001",
        role: "OWNER",
        tenantSlug: "synthetic-studio",
        tenantName: "Synthetic Studio",
        tenantStatus: "TRIALING",
        planTier: "STUDIO",
      },
      () => {
        trackServerEvent("api_mutation", { distinctId: "user_1" });
      },
    );
  });

  assert.ok(payload, "expected one capture");
  const properties = propertiesOf(payload);
  assert.equal(properties.tenant_id, "cm00000000000000000000001");
  assert.equal(properties.tenant_slug, undefined);
  assert.equal(properties.tenant_name, undefined);
  assert.equal(properties.tenant_status, undefined);
  assert.equal(properties.plan_tier, undefined);
  assert.equal(properties.user_role, undefined);
  assert.equal(properties.product, "production-engine");
  assert.equal(properties.surface, "server");
  // Grouping now comes from the ambient scope, so a route that never passed a
  // tenantId still groups by company.
  assert.deepEqual(properties.$groups, { tenant: "cm00000000000000000000001" });
});

test("outside a tenant scope nothing is invented", () => {
  const [payload] = captureEvents(() => {
    trackServerEvent("signup_requested", { distinctId: "anonymous" });
  });

  const properties = propertiesOf(payload);
  assert.equal(properties.product, "production-engine");
  assert.equal(properties.surface, "server");
  for (const key of [
    "tenant_id",
    "tenant_slug",
    "tenant_name",
    "tenant_status",
    "plan_tier",
    "$groups",
  ]) {
    assert.equal(properties[key], undefined, `${key} must not be guessed`);
  }
});

test("an explicitly named workspace is used and grouped", () => {
  // signup_verified runs before any tenant scope exists, so it names the
  // workspace itself. Without this the first event of a customer's life is
  // the one event that cannot be attributed to them.
  const [payload] = captureEvents(() => {
    trackServerEvent("signup_verified", {
      distinctId: "user_new",
      tenantId: "cm00000000000000000000002",
      tenantName: "New Studio",
    });
  });

  const properties = propertiesOf(payload);
  assert.equal(properties.tenant_id, "cm00000000000000000000002");
  assert.equal(properties.tenant_name, undefined);
  assert.deepEqual(properties.$groups, { tenant: "cm00000000000000000000002" });
  // The camelCase option names must not leak through as properties: one
  // workspace has to read the same from a tab and from a route handler.
  assert.equal(properties.tenantId, undefined);
  assert.equal(properties.tenantName, undefined);
});

test("arbitrary workspace strings never become analytics identity", () => {
  const [payload] = captureEvents(() => {
    runWithTenant({ tenantId: "ambient", tenantSlug: "ambient-slug" }, () => {
      trackServerEvent(
        "api_mutation",
        { distinctId: "u" },
        { tenant_slug: "explicit-slug" },
      );
    });
  });

  assert.equal(propertiesOf(payload).tenant_slug, undefined);
  assert.equal(propertiesOf(payload).tenant_id, undefined);
  assert.equal(propertiesOf(payload).$groups, undefined);
});

test("signup_verified names its workspace at the call site", () => {
  const source = read("app/api/auth/signup/verify/route.ts");
  assert.match(source, /trackServerEvent\("signup_verified"/);
  assert.match(source, /tenantId: outcome\.tenantId/);
});

/**
 * The workspace facts ride on the tenant read that already runs on every
 * authenticated request. If that select loses them, or the route wrapper stops
 * carrying them into the scope it builds by hand, every server event silently
 * goes back to being anonymous.
 */
test("the auth seam and route wrapper carry the workspace", () => {
  const authSeam = read("lib/app-auth.ts");
  assert.match(authSeam, /slug: true/);
  assert.match(authSeam, /planTier: true/);
  assert.match(authSeam, /tenantSlug: tenant\.slug/);

  const routeWrapper = read("lib/route-tenant.ts");
  assert.match(routeWrapper, /tenantSlug: ctx\.tenantSlug/);
  assert.match(routeWrapper, /planTier: ctx\.planTier/);
});
