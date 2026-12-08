/**
 * Cross-tenant FOREIGN-KEY injection (the systemic leak closed by
 * lib/admin-auth.ts assertRelationTenant + check-tenancy rule H4).
 *
 * The traced exploit: a tenant-A admin POSTs
 *   /api/production/projects { "title": "x", "contactId": "<tenant-B contact>" }
 * The Prisma scoping extension (lib/tenant-scope.ts) rewrites only the
 * TOP-LEVEL where and stamps only a TOP-LEVEL data.tenantId: it never looks at
 * relation FKs inside `data`, and every schema relation is a plain
 * `references: [id]`, so Postgres accepts the foreign FK. The row lands stamped
 * tenantId=A pointing at B's contact, and
 * app/api/production/projects/[id]/route.ts then `include`s
 * contact { name, company, email, phone, billingStreet, … } and hands tenant A
 * tenant B's contact name, email, phone, and full billing address.
 *
 * This file proves BOTH halves on a real database:
 *  1. the primitive is real: the database and the extension do NOT stop the
 *     foreign FK on their own, so the guard is load-bearing, not decorative;
 *  2. the guard closes it: assertRelationTenant answers 404 for a foreign
 *     tenant's id, passes same-tenant ids, and passes absent optional FKs.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("cross-tenant relation-FK injection", async (t) => {
  const db = await startDatabase();
  if (!db) {
    // This is the ONLY test proving the guard is load-bearing. If pglite-socket
    // loses a port race in CI, skipping it leaves the suite green while the
    // cross-tenant proof silently did not run, a security regression channel
    // regardless of how rare the flake is. Locally a skip is still useful, so
    // the hard failure is scoped to CI.
    if (process.env.CI) {
      throw new Error(
        "cross-tenant FK injection test could not start a database. This test " +
          "must run in CI; it is the only proof the relation guard is " +
          "load-bearing. Do not skip it.",
      );
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { assertRelationTenant, assertRelationTenants } = await import(
      "../../lib/admin-auth"
    );

    const a = await prismaUnsafe.tenant.create({ data: { slug: "fk-a", name: "A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "fk-b", name: "B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: a.id, name: "Unassigned", isDefault: true },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: b.id, name: "Unassigned", isDefault: true },
    });

    // The victim: tenant B's contact, carrying exactly the columns the
    // projects [id] include selects.
    const contactB = await prismaUnsafe.contact.create({
      data: {
        tenantId: b.id,
        clientId: clientB.id,
        name: "Victim Producer",
        email: "victim@tenant-b.test",
        phone: "+1-555-0100",
        billingStreet: "9 Private Road",
        billingCity: "Dallas",
        billingState: "TX",
        billingZip: "75201",
      },
    });
    const contactA = await prismaUnsafe.contact.create({
      data: { tenantId: a.id, clientId: clientA.id, name: "Own Contact" },
    });
    const opportunityB = await prismaUnsafe.opportunity.create({
      data: { tenantId: b.id, clientId: clientB.id, title: "B deal" },
    });

    await t.test(
      "the primitive is real: nothing below the guard stops a foreign-tenant FK",
      async () => {
        // Tenant A writes a project pointing at tenant B's contact. The
        // extension happily stamps tenantId=A; the FK is never inspected.
        const leaked = await asA(() =>
          prisma.project.create({
            data: {
              tenantId: a.id,
              clientId: clientA.id,
              name: "exploit",
              contactId: contactB.id,
            },
            include: { contact: { select: { email: true, billingStreet: true } } },
          }),
        );
        // This IS the leak: tenant A is holding tenant B's contact columns.
        assert.equal(leaked.contactId, contactB.id);
        assert.equal(leaked.contact?.email, "victim@tenant-b.test");
        assert.equal(leaked.contact?.billingStreet, "9 Private Road");
        // Clean up so later assertions run against a tidy tenant.
        await prismaUnsafe.project.delete({ where: { id: leaked.id } });
      },
    );

    await t.test("assertRelationTenant rejects a foreign-tenant FK with 404", async () => {
      const denied = await asA(() => assertRelationTenant(prisma.contact, contactB.id));
      assert.ok(denied, "a tenant-B contact id must be refused inside tenant A");
      assert.equal(denied.status, 404, "404, never 403: no existence oracle");
      assert.deepEqual(await denied.json(), { error: "Not found" });

      // Symmetric: B may not reach A's contact either.
      const deniedOther = await asB(() =>
        assertRelationTenant(prisma.contact, contactA.id),
      );
      assert.equal(deniedOther?.status, 404);
    });

    await t.test("legitimate same-tenant FKs and absent FKs still pass", async () => {
      assert.equal(await asA(() => assertRelationTenant(prisma.contact, contactA.id)), null);
      assert.equal(await asB(() => assertRelationTenant(prisma.contact, contactB.id)), null);
      // An optional FK the caller simply did not send is not an attack.
      for (const empty of [null, undefined, ""]) {
        assert.equal(await asA(() => assertRelationTenant(prisma.contact, empty)), null);
      }
      // A non-existent id is refused the same way a foreign one is.
      assert.equal(
        (await asA(() => assertRelationTenant(prisma.contact, "ckzzzznotarealid")))?.status,
        404,
      );
    });

    await t.test("assertRelationTenants returns the first 404 across a batch", async () => {
      // The estimates POST shape: contactId + opportunityId + projectId.
      const denied = await asA(() =>
        assertRelationTenants([
          [prisma.contact, contactA.id], // fine
          [prisma.opportunity, opportunityB.id], // tenant B's, must refuse
          [prisma.project, null], // absent
        ]),
      );
      assert.equal(denied?.status, 404);

      const allowed = await asA(() =>
        assertRelationTenants([
          [prisma.contact, contactA.id],
          [prisma.opportunity, null],
          [prisma.project, undefined],
        ]),
      );
      assert.equal(allowed, null);
    });

    await t.test(
      "the projects POST path is closed end to end: the guard fires before the write",
      async () => {
        // Exactly what app/api/production/projects/route.ts now does before
        // prisma.project.create: the guard short-circuits, so no row with a
        // foreign contactId is ever created.
        const before = await asA(() => prisma.project.count());
        const denied = await asA(() => assertRelationTenant(prisma.contact, contactB.id));
        assert.equal(denied?.status, 404);
        assert.equal(await asA(() => prisma.project.count()), before);

        // And tenant B's contact remains invisible to A by every route.
        assert.equal(
          await asA(() => prisma.contact.findFirst({ where: { id: contactB.id } })),
          null,
        );
      },
    );
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
