/**
 * CRM two-tenant isolation (phase 3). Proves the acceptance criteria:
 *  - Client / Contact / Opportunity are tenant-scoped: A never sees B's rows;
 *  - a brief can carry a client (the retrofit FK works), scoped;
 *  - opportunity value is integer cents, validated;
 *  - the reserved "Unassigned" client is per-tenant (one each, never shared);
 *  - email is NOT globally unique: the same address exists in both tenants.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("CRM isolation + client FK", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const crm = await import("../../lib/crm");

    const a = await prismaUnsafe.tenant.create({ data: { slug: "crm-a", name: "A" } });
    const b = await prismaUnsafe.tenant.create({ data: { slug: "crm-b", name: "B" } });
    const asA = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: a.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: b.id }, fn);

    await t.test("clients/contacts/opportunities are tenant-scoped", async () => {
      const acme = await asA(() => crm.createClient({ name: "Acme" }));
      await asB(() => crm.createClient({ name: "Globex" }));

      assert.deepEqual(
        (await asA(() => crm.listClients())).map((c) => c.name),
        ["Acme"]
      );
      assert.deepEqual(
        (await asB(() => crm.listClients())).map((c) => c.name),
        ["Globex"]
      );

      await asA(() => crm.createContact({ name: "Wile E", clientId: acme.id, email: "shared@x.test" }));
      await asB(() => crm.createContact({ name: "Other", email: "shared@x.test" }));
      // Same email in both tenants: proves NOT globally unique.
      assert.equal((await asA(() => crm.listContacts())).length, 1);
      assert.equal((await asB(() => crm.listContacts())).length, 1);

      await asA(() =>
        crm.createOpportunity({ title: "Big spot", clientId: acme.id, valueLowCents: 500000, valueHighCents: 900000 })
      );
      assert.equal((await asA(() => crm.listOpportunities())).length, 1);
      assert.equal((await asB(() => crm.listOpportunities())).length, 0);
    });

    await t.test("opportunity value rejects non-cents and inverted ranges", async () => {
      await assert.rejects(asA(() => crm.createOpportunity({ title: "x", valueLowCents: 10.5 })));
      await assert.rejects(asA(() => crm.createOpportunity({ title: "x", valueLowCents: -1 })));
      await assert.rejects(
        asA(() => crm.createOpportunity({ title: "x", valueLowCents: 900, valueHighCents: 100 }))
      );
    });

    await t.test("a contact/opportunity cannot reference another tenant's client", async () => {
      const acme = (await asA(() => crm.listClients())).find((c) => c.name === "Acme")!;
      // Tenant B tries to attach to tenant A's client id: must fail closed.
      await assert.rejects(
        asB(() => crm.createContact({ name: "X", clientId: acme.id })),
        /not found in this workspace/
      );
      await assert.rejects(
        asB(() => crm.createOpportunity({ title: "X", clientId: acme.id })),
        /not found in this workspace/
      );
    });

    await t.test("the Unassigned client is per-tenant (one each, distinct ids)", async () => {
      const ua = await asA(() => crm.ensureUnassignedClient());
      const ub = await asB(() => crm.ensureUnassignedClient());
      assert.notEqual(ua.id, ub.id);
      // Idempotent: a second call returns the same row.
      assert.equal((await asA(() => crm.ensureUnassignedClient())).id, ua.id);
    });

    await t.test("a brief can carry a client, scoped; cross-tenant client is invisible", async () => {
      const { prisma } = await import("../../lib/prisma");
      const acme = (await asA(() => crm.listClients())).find((c) => c.name === "Acme")!;
      const brief = await asA(() =>
        prisma.brief.create({ data: { tenantId: a.id, clientId: acme.id, title: "T", rawText: "B" } })
      );
      assert.equal(brief.clientId, acme.id);

      // Tenant B cannot see A's brief or A's client.
      assert.equal(await asB(() => prisma.brief.count()), 0);
      assert.equal(
        (await asB(() => crm.listClients())).some((c) => c.id === acme.id),
        false
      );
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
