/**
 * `--billing-status` against a tenant that already exists.
 *
 * The upsert in scripts/provision-user.ts used to set `status` only on its
 * create branch, so re-provisioning an existing workspace with
 * `--billing-status ACTIVE` reported success and changed nothing. It was
 * diagnosed by hand during onboarding verification because the output looks
 * identical either way.
 *
 * The fix has two halves, and this suite holds both:
 *
 *  1. An explicit billingStatus applies on update, not just on create.
 *  2. An ABSENT billingStatus leaves an existing tenant alone. The CLI used to
 *     pass "CANCELED" whenever the flag was omitted, so writing the resolved
 *     value unconditionally would demote every live TRIALING or ACTIVE
 *     workspace on any re-provision, a worse bug than the one being fixed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("provisionUser applies billingStatus to an existing tenant", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { provisionUser } = await import("../../scripts/provision-user");

    const statusOf = async (slug: string) =>
      (await prismaUnsafe.tenant.findUnique({ where: { slug } }))?.status;

    await t.test("a new tenant with no billingStatus starts CANCELED", async () => {
      const result = await provisionUser({
        email: "owner@harbor.test",
        tenantSlug: "harbor",
        tenantName: "Harbor Films",
      });
      assert.equal(result.billingStatus, "CANCELED");
      assert.equal(await statusOf("harbor"), "CANCELED");
    });

    // ── the bug ──────────────────────────────────────────────────────────
    await t.test("re-provisioning with ACTIVE promotes the existing tenant", async () => {
      const result = await provisionUser({
        email: "owner@harbor.test",
        tenantSlug: "harbor",
        tenantName: "Harbor Films",
        billingStatus: "ACTIVE",
      });

      assert.equal(
        await statusOf("harbor"),
        "ACTIVE",
        "the flag must reach the database, not just the create branch"
      );
      // The printed summary is read as proof the flag landed, so it has to
      // agree with the row.
      assert.equal(result.billingStatus, "ACTIVE");
      assert.equal(result.preexisting, true, "this was a re-provision, not a create");
    });

    await t.test("an explicit CANCELED still demotes when that is what was asked", async () => {
      await provisionUser({
        email: "owner@harbor.test",
        tenantSlug: "harbor",
        tenantName: "Harbor Films",
        billingStatus: "CANCELED",
      });
      assert.equal(await statusOf("harbor"), "CANCELED");
    });

    // ── the trap the fix must not introduce ──────────────────────────────
    await t.test("omitting billingStatus never demotes a live workspace", async () => {
      await provisionUser({
        email: "owner@northwind.test",
        tenantSlug: "northwind",
        tenantName: "Northwind Studio",
      });
      // What self-serve signup produces (lib/signup/service.ts).
      await prismaUnsafe.tenant.update({
        where: { slug: "northwind" },
        data: { status: "TRIALING" },
      });

      await provisionUser({
        email: "second@northwind.test",
        tenantSlug: "northwind",
        tenantName: "Northwind Studio",
        role: "ADMIN",
      });

      assert.equal(
        await statusOf("northwind"),
        "TRIALING",
        "a re-provision that said nothing about billing must not cancel a trial"
      );
    });

    await t.test("omitting billingStatus leaves a paid workspace ACTIVE", async () => {
      await prismaUnsafe.tenant.update({
        where: { slug: "northwind" },
        data: { status: "ACTIVE" },
      });
      await provisionUser({
        email: "third@northwind.test",
        tenantSlug: "northwind",
        tenantName: "Northwind Studio",
        role: "MEMBER",
      });
      assert.equal(await statusOf("northwind"), "ACTIVE");
    });

    await prismaUnsafe.$disconnect();
  } finally {
    await db.stop();
  }
});
