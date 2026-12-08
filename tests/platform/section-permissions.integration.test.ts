/**
 * Authority isolation end to end, against a real Postgres.
 *
 * The unit suite proves the decision function. This proves the wiring: that a
 * grant written on a Membership row reaches the request, that revoking a
 * session actually ends it, that the migration's backfill leaves existing
 * people exactly where they were, and that two concurrent cron sweeps cannot
 * both run.
 *
 * Multi-tenancy is the through-line. The same person is a member of two
 * workspaces with different authority in each, and every assertion checks that
 * one workspace's decision never leaks into the other.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("section grants, session revocation, and cron locking", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip(
      "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
    );
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  process.env.SESSION_SECRET = "integration-test-session-secret-0123456789";

  try {
    // `prisma` is the SCOPED client the app uses; `prismaUnsafe` is only for
    // setup that happens before any tenant exists. Reads inside withTenant use
    // the scoped client deliberately, so this suite exercises the same
    // filtering the product depends on rather than stepping around it.
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { tenantContextFromSession } = await import("../../lib/app-auth");
    const { issueSession, revokeSession, revokeSessionsForUser } =
      await import("../../lib/session-registry");
    const { verifySessionToken, getSessionSecret } =
      await import("../../lib/session-token");
    const { decidePathAccess, serializeSectionGrants, APP_SECTION_KEYS } =
      await import("../../lib/section-permissions");
    const { claimWorkflowLock, releaseWorkflowLock } =
      await import("../../lib/workflow-lock");

    // Two workspaces. `pat` belongs to both: a coordinator at Northlight, an
    // owner at Harbor. That is the case a per-user permission model gets
    // wrong and a per-membership model gets right.
    const north = await prismaUnsafe.tenant.create({
      data: { slug: "northlight", name: "Northlight", status: "ACTIVE" },
    });
    const harbor = await prismaUnsafe.tenant.create({
      data: { slug: "harbor", name: "Harbor", status: "ACTIVE" },
    });
    const pat = await prismaUnsafe.authUser.create({
      data: { email: "pat@example.com", passwordHash: "scrypt$x", name: "Pat" },
    });

    await prismaUnsafe.membership.create({
      data: {
        tenantId: north.id,
        clerkUserId: pat.id,
        email: pat.email,
        role: "MEMBER",
        status: "ACTIVE",
        permissions: serializeSectionGrants([
          "production",
          "pre_pro",
          "documents",
        ]),
      },
    });
    await prismaUnsafe.membership.create({
      data: {
        tenantId: harbor.id,
        clerkUserId: pat.id,
        email: pat.email,
        role: "OWNER",
        status: "ACTIVE",
      },
    });

    const resolve = async (token: string) =>
      tenantContextFromSession(
        await verifySessionToken(token, getSessionSecret()),
      );

    await t.test("a grant reaches the request it was written for", async () => {
      const { token } = await issueSession({
        userId: pat.id,
        tenantId: north.id,
        email: pat.email,
        tokenVersion: pat.tokenVersion,
      });
      const ctx = await resolve(token);
      assert.ok(ctx, "the session should resolve");
      assert.deepEqual(ctx.sections, ["production", "pre_pro", "documents"]);

      assert.equal(
        decidePathAccess("/api/production/callsheets/x", {
          role: ctx.role,
          sections: ctx.sections,
        }).allow,
        true,
      );
      assert.equal(
        decidePathAccess("/app/production/projects", {
          role: ctx.role,
          sections: ctx.sections,
        }).allow,
        true,
      );
      assert.equal(
        decidePathAccess("/app/financials", {
          role: ctx.role,
          sections: ctx.sections,
        }).allow,
        false,
      );
      assert.equal(
        decidePathAccess("/api/finance/cash-position", {
          role: ctx.role,
          sections: ctx.sections,
        }).allow,
        false,
      );
      assert.equal(
        decidePathAccess("/api/system/sessions", {
          role: ctx.role,
          sections: ctx.sections,
        }).allow,
        false,
      );
    });

    await t.test(
      "the same person carries different authority per workspace",
      async () => {
        const { token } = await issueSession({
          userId: pat.id,
          tenantId: harbor.id,
          email: pat.email,
          tokenVersion: pat.tokenVersion,
        });
        const ctx = await resolve(token);
        assert.ok(ctx);
        assert.equal(ctx.role, "OWNER");
        // Owner at Harbor: everything open, including the money they cannot see
        // at Northlight one line above.
        assert.deepEqual(
          [...ctx.sections!].sort(),
          [...APP_SECTION_KEYS].sort(),
        );
        assert.equal(
          decidePathAccess("/app/financials", {
            role: ctx.role,
            sections: ctx.sections,
          }).allow,
          true,
        );
      },
    );

    await t.test(
      "narrowing a grant takes effect on the next request",
      async () => {
        const { token } = await issueSession({
          userId: pat.id,
          tenantId: north.id,
          email: pat.email,
          tokenVersion: pat.tokenVersion,
        });
        const before = (await resolve(token))!;
        assert.equal(
          decidePathAccess("/app/documents", {
            role: before.role,
            sections: before.sections,
          }).allow,
          true,
        );

        await withTenant({ tenantId: north.id }, () =>
          prisma.membership.updateMany({
            where: { clerkUserId: pat.id },
            data: { permissions: serializeSectionGrants(["production"]) },
          }),
        );

        // Same cookie, no re-login: the grant is read from the row every time.
        const after = (await resolve(token))!;
        assert.equal(
          decidePathAccess("/app/documents", {
            role: after.role,
            sections: after.sections,
          }).allow,
          false,
        );
        // Put it back for the tests below.
        await withTenant({ tenantId: north.id }, () =>
          prisma.membership.updateMany({
            where: { clerkUserId: pat.id },
            data: {
              permissions: serializeSectionGrants([
                "production",
                "pre_pro",
                "documents",
              ]),
            },
          }),
        );
      },
    );

    await t.test(
      "revoking one session ends it and leaves the others alone",
      async () => {
        const laptop = await issueSession({
          userId: pat.id,
          tenantId: north.id,
          email: pat.email,
          tokenVersion: pat.tokenVersion,
        });
        const phone = await issueSession({
          userId: pat.id,
          tenantId: north.id,
          email: pat.email,
          tokenVersion: pat.tokenVersion,
        });
        assert.ok(await resolve(laptop.token));
        assert.ok(await resolve(phone.token));

        await withTenant({ tenantId: north.id }, () =>
          revokeSession(laptop.sessionId, "owner-1"),
        );

        assert.equal(
          await resolve(laptop.token),
          null,
          "the revoked cookie must stop working immediately",
        );
        assert.ok(
          await resolve(phone.token),
          "the other device must be untouched",
        );
      },
    );

    await t.test(
      "a session id from another workspace cannot be revoked",
      async () => {
        const atHarbor = await issueSession({
          userId: pat.id,
          tenantId: harbor.id,
          email: pat.email,
          tokenVersion: pat.tokenVersion,
        });
        // Northlight tries to revoke a Harbor session id.
        const count = await withTenant({ tenantId: north.id }, () =>
          revokeSession(atHarbor.sessionId, "northlight-owner"),
        );
        assert.equal(count, 0, "the scoped update must match nothing");
        assert.ok(
          await resolve(atHarbor.token),
          "the Harbor session must still work",
        );
      },
    );

    await t.test(
      "bulk revoke is scoped to the workspace that ran it",
      async () => {
        const atNorth = await issueSession({
          userId: pat.id,
          tenantId: north.id,
          email: pat.email,
          tokenVersion: pat.tokenVersion,
        });
        const atHarbor = await issueSession({
          userId: pat.id,
          tenantId: harbor.id,
          email: pat.email,
          tokenVersion: pat.tokenVersion,
        });

        await withTenant({ tenantId: north.id }, () =>
          revokeSessionsForUser(pat.id, "northlight-owner"),
        );

        assert.equal(
          await resolve(atNorth.token),
          null,
          "Northlight sessions end",
        );
        assert.ok(
          await resolve(atHarbor.token),
          "letting someone go from one workspace must not sign them out of another",
        );
      },
    );

    await t.test("removing the membership still fails closed", async () => {
      const casual = await prismaUnsafe.authUser.create({
        data: { email: "casual@example.com", passwordHash: "scrypt$x" },
      });
      await prismaUnsafe.membership.create({
        data: {
          tenantId: north.id,
          clerkUserId: casual.id,
          email: casual.email,
          role: "MEMBER",
          status: "ACTIVE",
          permissions: { sections: ["documents"] },
        },
      });
      const { token } = await issueSession({
        userId: casual.id,
        tenantId: north.id,
        email: casual.email,
        tokenVersion: casual.tokenVersion,
      });
      assert.ok(await resolve(token));

      await withTenant({ tenantId: north.id }, () =>
        prisma.membership.updateMany({
          where: { clerkUserId: casual.id },
          data: { status: "SUSPENDED" },
        }),
      );
      assert.equal(
        await resolve(token),
        null,
        "a suspended member is locked out",
      );
    });

    await t.test(
      "the migration leaves existing members where they were",
      async () => {
        // Reproduce the pre-migration state: a membership whose permissions
        // column is still the unused '{}' default the column shipped with.
        const legacy = await prismaUnsafe.authUser.create({
          data: { email: "legacy@example.com", passwordHash: "scrypt$x" },
        });
        await prismaUnsafe.membership.create({
          data: {
            tenantId: north.id,
            clerkUserId: legacy.id,
            email: legacy.email,
            role: "MEMBER",
            status: "ACTIVE",
            permissions: {},
          },
        });

        // Run the migration's backfill statement exactly as written.
        const { readFileSync } = await import("node:fs");
        const path = await import("node:path");
        const sql = readFileSync(
          path.join(
            process.cwd(),
            "prisma/migrations/20260819000000_section_permissions_sessions_locks/migration.sql",
          ),
          "utf8",
        );
        const backfill = sql.slice(sql.lastIndexOf('UPDATE "Membership"'));
        await prismaUnsafe.$executeRawUnsafe(backfill);

        const { token } = await issueSession({
          userId: legacy.id,
          tenantId: north.id,
          email: legacy.email,
          tokenVersion: legacy.tokenVersion,
        });
        const ctx = await resolve(token);
        assert.ok(ctx);
        assert.deepEqual(
          [...ctx.sections!].sort(),
          [...APP_SECTION_KEYS].sort(),
          "an existing member must keep every section they could reach before",
        );
        assert.equal(
          decidePathAccess("/app/financials", {
            role: ctx.role,
            sections: ctx.sections,
          }).allow,
          true,
        );

        // And the owner, whose access never depended on a grant row at all.
        const owner = await withTenant({ tenantId: harbor.id }, () =>
          prisma.membership.findFirst({
            where: { clerkUserId: pat.id },
            select: { permissions: true },
          }),
        );
        assert.deepEqual(
          owner?.permissions,
          {},
          "the backfill must not have written grants for the owner",
        );
        const harborSession = await issueSession({
          userId: pat.id,
          tenantId: harbor.id,
          email: pat.email,
          tokenVersion: pat.tokenVersion,
        });
        const ownerCtx = await resolve(harborSession.token);
        assert.equal(
          decidePathAccess("/app/financials", {
            role: ownerCtx!.role,
            sections: ownerCtx!.sections,
          }).allow,
          true,
          "the owner must never be locked out of their own product",
        );

        // Re-running is a no-op, not an overwrite.
        await withTenant({ tenantId: north.id }, () =>
          prisma.membership.updateMany({
            where: { clerkUserId: legacy.id },
            data: { permissions: serializeSectionGrants(["documents"]) },
          }),
        );
        await prismaUnsafe.$executeRawUnsafe(backfill);
        const after = await withTenant({ tenantId: north.id }, () =>
          prisma.membership.findFirst({
            where: { clerkUserId: legacy.id },
            select: { permissions: true },
          }),
        );
        assert.deepEqual(
          after?.permissions,
          { sections: ["documents"] },
          "a second run must not widen a grant an owner has since narrowed",
        );
      },
    );

    await t.test(
      "a second cron sweep cannot start while one is running",
      async () => {
        const key = "cron:test-sweep";
        assert.equal(
          await claimWorkflowLock(key, 60_000),
          true,
          "first claim wins",
        );
        assert.equal(
          await claimWorkflowLock(key, 60_000),
          false,
          "the overlapping tick must be turned away",
        );

        await releaseWorkflowLock(key);
        assert.equal(
          await claimWorkflowLock(key, 60_000),
          true,
          "the slot is available again once the sweep finishes",
        );

        // A crashed run leaves the lock held; the TTL is what frees it.
        await releaseWorkflowLock(key);
        assert.equal(
          await claimWorkflowLock(key, -1),
          true,
          "claim with a lapsed TTL",
        );
        assert.equal(
          await claimWorkflowLock(key, 60_000),
          true,
          "an expired lock does not block the next sweep forever",
        );
      },
    );

    await t.test("concurrent claims elect exactly one winner", async () => {
      const key = "cron:test-race";
      const results = await Promise.all(
        Array.from({ length: 8 }, () => claimWorkflowLock(key, 60_000)),
      );
      assert.equal(
        results.filter(Boolean).length,
        1,
        `exactly one caller may win, got ${results.filter(Boolean).length}`,
      );
    });
  } finally {
    await db.stop();
  }
});
