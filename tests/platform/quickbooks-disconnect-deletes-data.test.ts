/**
 * QuickBooks disconnect must delete the QuickBooks data PE copied into its
 * own database for that workspace (report snapshots, and account/term
 * lookups cached from lib/quickbooks-items.ts), so PE can truthfully tell
 * Intuit "data is deleted on disconnect". It must not touch another
 * tenant's QuickBooks data, and it must not touch PE's own records.
 *
 * Drives the real route handler (app/api/admin/quickbooks/disconnect/route.ts)
 * through the real withTenantRoute wrapper and the real tenant-scoped Prisma
 * client. Only the session/identity resolution is injected (the same
 * pattern as tests/platform/project-crew-write-boundaries.integration.test.ts),
 * and the outbound Intuit token-revoke request is mocked so the test never
 * hits the network.
 */
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { NextResponse } from "next/server";
import ts from "typescript";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";
import type { ResolvedRouteContext } from "../../lib/route-tenant";

const ROOT = path.resolve(import.meta.dirname, "../..");
const ROUTE = "app/api/admin/quickbooks/disconnect/route.ts";
type Identity = NonNullable<ResolvedRouteContext>;
type RouteHandler = () => Promise<Response>;

test("disconnect deletes this tenant's QuickBooks data, leaves another tenant's data and PE's own records intact", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.QUICKBOOKS_ENCRYPTION_KEY = "test-only-key-with-enough-entropy";
  process.env.QUICKBOOKS_CLIENT_ID = "test-client-id";
  process.env.QUICKBOOKS_CLIENT_SECRET = "test-client-secret";

  const originalFetch = globalThis.fetch;
  let revokeCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("oauth2/tokens/revoke")) {
      revokeCalls++;
      assert.equal(init?.method, "POST");
      return new Response(JSON.stringify({}), { status: 200 });
    }
    throw new Error("unexpected fetch in test: " + url);
  }) as typeof fetch;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenantRoute } = await import("../../lib/route-tenant");
    const { encryptQuickBooksSecret } = await import("../../lib/quickbooks");
    const runtimeRequire = createRequire(import.meta.url);
    const identities = new AsyncLocalStorage<Identity | null>();

    function loadRoute(): { POST: RouteHandler } {
      const { outputText } = ts.transpileModule(readFileSync(path.join(ROOT, ROUTE), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        fileName: ROUTE,
      });
      const exports: Record<string, RouteHandler> = {};
      const scopedRequire = (id: string): unknown => {
        if (id === "@/lib/route-tenant") {
          return { withTenantRoute: (handler: RouteHandler) => withTenantRoute(handler, async () => identities.getStore() ?? null) };
        }
        if (id === "@/lib/admin-auth") {
          return {
            requireAdminUser: async (options: { adminOnly?: boolean } = {}) => {
              const identity = identities.getStore();
              if (!identity) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
              const role = identity.role === "OWNER" || identity.role === "ADMIN" ? "admin" : "producer";
              if (options.adminOnly && role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
              return {
                id: identity.userId!, tenantId: identity.tenantId, role,
                name: "Synthetic QB checker", email: "qb-checker@example.invalid", permissions: [],
                dashboardVariant: null, producerOsEnabled: true, accessibleProjectIds: null,
              };
            },
          };
        }
        return runtimeRequire(id.startsWith("@/") ? path.join(ROOT, id.slice(2)) : id);
      };
      new Function("require", "exports", outputText)(scopedRequire, exports);
      return exports as { POST: RouteHandler };
    }

    const tenantA = await prisma.tenant.create({ data: { slug: "qb-disconnect-a", name: "QB Disconnect A" } });
    const tenantB = await prisma.tenant.create({ data: { slug: "qb-disconnect-b", name: "QB Disconnect B" } });
    const asTenant = <T>(tenantId: string, fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true }, fn);

    async function seedQuickBooksData(tenantId: string) {
      return asTenant(tenantId, async () => {
        await prisma.quickBooksConnection.create({
          data: {
            tenantId, realmId: "realm-" + tenantId, connected: true, companyName: "Acme " + tenantId,
            accessTokenEncrypted: encryptQuickBooksSecret("access-" + tenantId),
            refreshTokenEncrypted: encryptQuickBooksSecret("refresh-" + tenantId),
            accessTokenExpiresAt: new Date(Date.now() + 3600_000),
            refreshTokenExpiresAt: new Date(Date.now() + 86_400_000),
          },
        });
        await prisma.qboSnapshot.create({
          data: {
            tenantId, realmId: "realm-" + tenantId, snapshotType: "pnl",
            payload: { rows: [] }, computed: {}, staleAfter: new Date(Date.now() + 3600_000),
          },
        });
        await prisma.qbAccountMap.create({
          data: { tenantId, category: "CREW", qbAccountId: "acct-1", qbAccountName: "Crew Income" },
        });
        await prisma.qbTermMap.create({
          data: { tenantId, code: "net_30", qbTermId: "term-1", qbTermName: "Net 30", dueDays: 30 },
        });
        await prisma.qbReconcileAlert.create({
          data: { tenantId, qbInvoiceId: "qb-inv-1", driftKind: "amount", localValue: "100", qbValue: "150" },
        });
        // A PE-owned record with a QuickBooks linkage field, to prove
        // disconnect leaves it untouched.
        const client = await prisma.client.create({ data: { tenantId, name: "Client " + tenantId } });
        return { client };
      });
    }

    const seededA = await seedQuickBooksData(tenantA.id);
    await seedQuickBooksData(tenantB.id);

    const owner: Identity = { tenantId: tenantA.id, userId: "synthetic-qb-owner", role: "OWNER", status: "ACTIVE", accessibleProjectIds: null };
    const response = await identities.run(owner, () => loadRoute().POST());
    assert.equal(response.status, 200, await response.clone().text());
    const body = await response.json();
    assert.equal(body.success, true);
    assert.deepEqual(body.deleted, { snapshots: 1, accountMaps: 1, termMaps: 1, reconcileAlerts: 1 });
    assert.equal(revokeCalls, 1, "the Intuit revoke endpoint was called exactly once");

    // Tenant A: QuickBooks-sourced data is gone.
    assert.equal(await prismaUnsafe.qboSnapshot.count({ where: { tenantId: tenantA.id } }), 0);
    assert.equal(await prismaUnsafe.qbAccountMap.count({ where: { tenantId: tenantA.id } }), 0);
    assert.equal(await prismaUnsafe.qbTermMap.count({ where: { tenantId: tenantA.id } }), 0);
    assert.equal(await prismaUnsafe.qbReconcileAlert.count({ where: { tenantId: tenantA.id } }), 0);
    const connectionA = await prismaUnsafe.quickBooksConnection.findFirstOrThrow({ where: { tenantId: tenantA.id } });
    assert.equal(connectionA.connected, false);
    assert.equal(connectionA.realmId, null);
    assert.equal(connectionA.accessTokenEncrypted, null);
    assert.equal(connectionA.refreshTokenEncrypted, null);

    // PE's own record (Client) is untouched.
    const clientA = await prismaUnsafe.client.findFirstOrThrow({ where: { id: seededA.client.id } });
    assert.equal(clientA.name, "Client " + tenantA.id);

    // Tenant B's QuickBooks data is fully intact: disconnect is tenant-scoped.
    assert.equal(await prismaUnsafe.qboSnapshot.count({ where: { tenantId: tenantB.id } }), 1);
    assert.equal(await prismaUnsafe.qbAccountMap.count({ where: { tenantId: tenantB.id } }), 1);
    assert.equal(await prismaUnsafe.qbTermMap.count({ where: { tenantId: tenantB.id } }), 1);
    assert.equal(await prismaUnsafe.qbReconcileAlert.count({ where: { tenantId: tenantB.id } }), 1);
    const connectionB = await prismaUnsafe.quickBooksConnection.findFirstOrThrow({ where: { tenantId: tenantB.id } });
    assert.equal(connectionB.connected, true);
    assert.ok(connectionB.refreshTokenEncrypted);

    await prisma.$disconnect();
  } finally {
    globalThis.fetch = originalFetch;
    await db.stop();
  }
});
