/**
 * Auth + RBAC contracts at the tenant gate (02-PHASED-PR-PLAYBOOK §Phase 1).
 *
 * The single fail-closed gate is enterTenantGated (lib/tenant-gate.ts):
 * minimum-role enforcement against the Membership ROW inside the tenant scope,
 * and the plan/billing write gate, both per request. lib/app-auth.ts resolves
 * the pe_session cookie to the context these cases build directly, so driving
 * the gate is the same code path a real request takes once identity is known.
 * These tests prove the acceptance criteria:
 *  - a MEMBER cannot reach an OWNER/ADMIN route (403);
 *  - a context whose user has no Membership row fails closed;
 *  - role changes change capability (flip the row, capability follows);
 *  - a suspended tenant is read-only (write path → 402), reads still work;
 *  - tenant A cannot reach tenant B data through the gate, and B's membership
 *    row can never satisfy A's role gate.
 *
 * Session resolution itself (cookie → context, revoked membership, epoch) is
 * covered in native-auth.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("enterTenantGated RBAC + billing gate", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { enterTenantGated, InsufficientRoleError } = await import(
      "../../lib/tenant-gate"
    );
    const { TenantNotWritableError } = await import("../../lib/billing/enforcement");
    const { withTenant } = await import("../../lib/tenant-context");

    // Arrange: two tenants, three memberships.
    const a = await prismaUnsafe.tenant.create({
      data: { slug: "rbac-a", name: "Tenant A" },
    });
    const b = await prismaUnsafe.tenant.create({
      data: { slug: "rbac-b", name: "Tenant B" },
    });
    await withTenant({ tenantId: a.id }, async () => {
      await prisma.membership.create({
        data: { tenantId: a.id, clerkUserId: "user_owner", email: "o@a.test", role: "OWNER" },
      });
      await prisma.membership.create({
        data: { tenantId: a.id, clerkUserId: "user_member", email: "m@a.test", role: "MEMBER" },
      });
    });
    await withTenant({ tenantId: b.id }, async () => {
      await prisma.membership.create({
        data: { tenantId: b.id, clerkUserId: "user_b_owner", email: "o@b.test", role: "OWNER" },
      });
    });

    /**
     * A context shaped exactly as lib/app-auth.ts hands one to the gate. The
     * `role` carried here is deliberately NOT what the gate trusts: every case
     * below turns on the Membership row, which is the point of the gate.
     */
    const inTenantA = (userId: string, status: "ACTIVE" | "SUSPENDED" = "ACTIVE") => ({
      tenantId: a.id,
      userId,
      role: "MEMBER" as const,
      status,
    });

    await t.test("MEMBER cannot reach an ADMIN or OWNER route (403)", async () => {
      for (const role of ["ADMIN", "OWNER"] as const) {
        await assert.rejects(
          enterTenantGated(inTenantA("user_member"), async () => "reached", { role }),
          (err: Error) => {
            assert.ok(err instanceof InsufficientRoleError);
            assert.equal(err.httpStatus, 403);
            return true;
          }
        );
      }
    });

    await t.test("OWNER passes every role gate; MEMBER passes the MEMBER gate", async () => {
      for (const role of ["MEMBER", "ADMIN", "OWNER"] as const) {
        assert.equal(
          await enterTenantGated(inTenantA("user_owner"), async () => "ok", { role }),
          "ok"
        );
      }
      assert.equal(
        await enterTenantGated(inTenantA("user_member"), async () => "ok", { role: "MEMBER" }),
        "ok"
      );
    });

    await t.test("a context with no Membership row fails closed", async () => {
      await assert.rejects(
        enterTenantGated(inTenantA("user_ghost"), async () => "reached", { role: "MEMBER" }),
        InsufficientRoleError
      );
    });

    await t.test("role changes change capability (row is the truth)", async () => {
      const gated = () =>
        enterTenantGated(inTenantA("user_member"), async () => "ok", { role: "ADMIN" });
      await assert.rejects(gated(), InsufficientRoleError);
      await withTenant({ tenantId: a.id }, async () => {
        await prisma.membership.update({
          where: { tenantId_clerkUserId: { tenantId: a.id, clerkUserId: "user_member" } },
          data: { role: "ADMIN" },
        });
      });
      assert.equal(await gated(), "ok");
      // Restore for later cases.
      await withTenant({ tenantId: a.id }, async () => {
        await prisma.membership.update({
          where: { tenantId_clerkUserId: { tenantId: a.id, clerkUserId: "user_member" } },
          data: { role: "MEMBER" },
        });
      });
    });

    await t.test("B's membership can never satisfy A's role gate", async () => {
      // user_b_owner is an OWNER, of tenant B. Inside A's scope the
      // Membership lookup is tenant-scoped, so the row is invisible.
      await assert.rejects(
        enterTenantGated(inTenantA("user_b_owner"), async () => "reached", { role: "MEMBER" }),
        InsufficientRoleError
      );
    });

    await t.test("suspended tenant: writes 402, reads still run", async () => {
      await assert.rejects(
        enterTenantGated(inTenantA("user_owner", "SUSPENDED"), async () => "wrote", {
          write: true,
        }),
        (err: Error) => {
          assert.ok(err instanceof TenantNotWritableError);
          assert.equal(err.httpStatus, 402);
          return true;
        }
      );
      // The read-only grace guarantee: the same gate without `write` runs.
      const reads = await enterTenantGated(inTenantA("user_owner", "SUSPENDED"), async () =>
        prisma.membership.count()
      );
      assert.equal(reads, 2);
    });

    await t.test("tenant A cannot read tenant B rows through the gate", async () => {
      const emails = await enterTenantGated(inTenantA("user_owner"), async () => {
        const rows = await prisma.membership.findMany();
        return rows.map((r) => r.email).sort();
      });
      assert.deepEqual(emails, ["m@a.test", "o@a.test"]);
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
