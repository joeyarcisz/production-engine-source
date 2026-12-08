/**
 * People-domain two-tenant isolation (clone module 1). Proves on a real DB:
 *  - Person / Contact / CrewMember / PersonRateCard / PersonFollowUp /
 *    W9Request / Activity are tenant-walled (cross-tenant reads: null/empty);
 *  - the CrewMember partial unique frees an email on soft-delete but blocks
 *    a live duplicate within one tenant, while the SAME email lives happily
 *    in another tenant;
 *  - the .vcf/.csv import dedup upserts stay inside the importing tenant;
 *  - the client-level write gate blocks people-domain mutations on a
 *    read-only tenant context (402 class).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("people domain isolation", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { TenantScopeWriteError } = await import("../../lib/tenant-scope");
    const { upsertPersonFromCandidate } = await import("../../lib/contacts-dedup");

    const a = await prismaUnsafe.tenant.create({ data: { slug: "ppl-a", name: "A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "ppl-b", name: "B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    await t.test("role projections + satellites are tenant-walled", async () => {
      const pa = await asA(() =>
        prisma.person.create({ data: { tenantId: a.id, displayName: "A Person", primaryEmail: "x@a.test" } })
      );
      await asA(() =>
        prisma.contact.create({ data: { tenantId: a.id, personId: pa.id, name: "A Client", stage: "lead" } })
      );
      await asA(() =>
        prisma.personFollowUp.create({
          data: { tenantId: a.id, personId: pa.id, title: "call", type: "call", dueAt: new Date() },
        })
      );
      await asA(() =>
        prisma.w9Request.create({ data: { tenantId: a.id, personId: pa.id } })
      );
      await asA(() =>
        prisma.personRateCard.create({
          data: { tenantId: a.id, personId: pa.id, dayRateCents: 75000, createdByUserId: "u_a" },
        })
      );
      await asA(() =>
        prisma.activity.create({ data: { tenantId: a.id, type: "note", description: "hello" } })
      );

      // B sees nothing, by id or by list.
      assert.equal(await asB(() => prisma.person.findFirst({ where: { id: pa.id } })), null);
      assert.equal(await asB(() => prisma.person.count()), 0);
      assert.equal(await asB(() => prisma.contact.count()), 0);
      assert.equal(await asB(() => prisma.personFollowUp.count()), 0);
      assert.equal(await asB(() => prisma.w9Request.count()), 0);
      assert.equal(await asB(() => prisma.personRateCard.count()), 0);
      assert.equal(await asB(() => prisma.activity.count()), 0);
    });

    await t.test("import dedup upserts stay inside the importing tenant", async () => {
      await asB(() =>
        upsertPersonFromCandidate(prisma, b.id, {
          displayName: "Import Only B",
          primaryEmail: "import@x.test",
          phoneMobile: null,
          phoneOffice: null,
          city: null,
          state: null,
          country: null,
          instagramHandle: null,
          linkedinUrl: null,
          website: null,
        })
      );
      assert.equal(await asA(() => prisma.person.count({ where: { primaryEmail: "import@x.test" } })), 0);
      assert.equal(await asB(() => prisma.person.count({ where: { primaryEmail: "import@x.test" } })), 1);
    });

    await t.test("read-only tenant context blocks people mutations at the client", async () => {
      await assert.rejects(
        withTenant({ tenantId: a.id, writable: false }, () =>
          prisma.person.create({ data: { tenantId: a.id, displayName: "Nope" } })
        ),
        TenantScopeWriteError
      );
      // Reads still work (read-only grace).
      assert.ok((await withTenant({ tenantId: a.id, writable: false }, () => prisma.person.count())) >= 1);
    });
    await t.test("crew email partial unique: per-tenant, soft-delete frees it", async () => {
      await asA(() =>
        prisma.crewMember.create({ data: { tenantId: a.id, name: "G1", role: "Gaffer", email: "g@x.test" } })
      );
      // Same email in tenant B: fine (per-tenant unique).
      await asB(() =>
        prisma.crewMember.create({ data: { tenantId: b.id, name: "G2", role: "Gaffer", email: "g@x.test" } })
      );
      // Soft-delete releases the address in A...
      await asA(() =>
        prisma.crewMember.updateMany({ where: { email: "g@x.test" }, data: { deletedAt: new Date() } })
      );
      await asA(() =>
        prisma.crewMember.create({ data: { tenantId: a.id, name: "G4", role: "Grip", email: "g@x.test" } })
      );
      // ...and a LIVE duplicate in A is blocked by the partial unique.
      // (Kept LAST: pglite-socket drops the connection after a constraint
      // error, so nothing may query after this expected rejection.)
      await assert.rejects(
        asA(() =>
          prisma.crewMember.create({ data: { tenantId: a.id, name: "G3", role: "Grip", email: "g@x.test" } })
        )
      );
    });


  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
