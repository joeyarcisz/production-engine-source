import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = process.cwd();

test("contact restore route keeps the auth and tenant boundaries", () => {
  const source = readFileSync(
    path.join(ROOT, "app/api/people/contacts/[id]/restore/route.ts"),
    "utf8",
  );
  // Was adminOnly. Undeleting a contact you deleted is the ordinary work of
  // the `crm` section, and lib/section-permissions.ts now says so; the seam
  // itself still has to be authorizeRequest and still has to be wrapped.
  assert.match(source, /authorizeRequest\(/);
  assert.doesNotMatch(source, /adminOnly/);
  assert.match(source, /restoreContact\(id\)/);
  assert.match(source, /export const POST = withTenantRoute\(POST_inner\)/);
});

test("contact restore is isolated, conflict-safe, and auditable", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }

  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { restoreContact } = await import("../../lib/contact-restore");
    const { withTenant } = await import("../../lib/tenant-context");

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "contact-restore-a", name: "Contact Restore A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "contact-restore-b", name: "Contact Restore B" },
    });
    const asA = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, fn);
    const asB = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenantB.id }, fn);

    const activeA = await asA(() =>
      prisma.contact.create({
        data: { tenantId: tenantA.id, name: "Active A" },
      }),
    );
    const deletedA = await asA(() =>
      prisma.contact.create({
        data: {
          tenantId: tenantA.id,
          name: "Archived A",
          deletedAt: new Date(),
        },
      }),
    );
    const deletedB = await asB(() =>
      prisma.contact.create({
        data: {
          tenantId: tenantB.id,
          name: "Archived B",
          deletedAt: new Date(),
        },
      }),
    );

    await t.test("missing and foreign ids are indistinguishable", async () => {
      assert.deepEqual(await asA(() => restoreContact("missing-contact")), {
        status: "not_found",
      });
      assert.deepEqual(await asA(() => restoreContact(deletedB.id)), {
        status: "not_found",
      });
      assert.ok(
        (await prismaUnsafe.contact.findUnique({ where: { id: deletedB.id } }))
          ?.deletedAt,
      );
    });

    await t.test("an active contact returns a conflict result", async () => {
      assert.deepEqual(await asA(() => restoreContact(activeA.id)), {
        status: "not_deleted",
      });
    });

    await t.test("a deleted contact is restored once and logged", async () => {
      const result = await asA(() => restoreContact(deletedA.id));
      assert.deepEqual(result, {
        status: "restored",
        contactId: deletedA.id,
        name: "Archived A",
      });

      const restored = await prismaUnsafe.contact.findUnique({
        where: { id: deletedA.id },
      });
      assert.equal(restored?.deletedAt, null);

      const activity = await asA(() =>
        prisma.activity.findFirst({
          where: { contactId: deletedA.id, action: "restore" },
        }),
      );
      assert.equal(activity?.description, "Restored contact: Archived A");

      assert.deepEqual(await asA(() => restoreContact(deletedA.id)), {
        status: "not_deleted",
      });
      assert.equal(
        await asA(() =>
          prisma.activity.count({
            where: { contactId: deletedA.id, action: "restore" },
          }),
        ),
        1,
      );
    });
  } finally {
    const { prismaUnsafe } = await import("../../lib/prisma");
    await prismaUnsafe.$disconnect();
    await db.stop();
  }
});
