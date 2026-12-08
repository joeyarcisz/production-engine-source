/**
 * The billing portal opens with the configuration for the cheapest plan the
 * workspace's team fits today, counted the way Checkout and the plan limits
 * count (lib/billing/portal-fit.ts). One plan is sold, with unlimited seats
 * and live jobs, so every team opens on it. The map below still holds the old
 * tiers' and founders' configurations, as production's may, to prove none of
 * them is ever opened.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { startDatabase } from "./helpers/ephemeral-db";

const MAP = {
  "standard:SOLO": "bpc_solo",
  "standard:STUDIO": "bpc_producer",
  "standard:PRODUCTION": "bpc_studio",
  "standard:AGENCY": "bpc_company",
  "founding:SOLO": "bpc_founding_solo",
  "founding:STUDIO": "bpc_founding_producer",
  "founding:PRODUCTION": "bpc_founding_studio",
  "standard:NONE": "bpc_none",
};

test("the portal opens with the floor the team fits", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  const savedMap = process.env.STRIPE_PORTAL_CONFIGURATIONS;
  const savedSingle = process.env.STRIPE_PORTAL_CONFIGURATION_ID;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { portalConfigurationFor } = await import("../../lib/billing/portal-fit");
    const { EXAMPLE_ID_PREFIX } = await import("../../lib/example-project");

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "portal-fit", name: "Portal Fit Films", createdAt: new Date("2026-01-01T00:00:00Z") },
    });
    const opens = () => withTenant({ tenantId: tenant.id }, () => portalConfigurationFor(tenant.id));

    await t.test("with no map, the single configuration it always used", async () => {
      delete process.env.STRIPE_PORTAL_CONFIGURATIONS;
      process.env.STRIPE_PORTAL_CONFIGURATION_ID = "bpc_legacy";
      assert.equal(await opens(), "bpc_legacy");
    });

    process.env.STRIPE_PORTAL_CONFIGURATIONS = JSON.stringify(MAP);

    await withTenant({ tenantId: tenant.id }, async () => {
      await prisma.membership.create({
        data: { tenantId: tenant.id, clerkUserId: "owner", email: "owner@example.com" },
      });
    });

    await t.test("one person and no jobs: the plan", async () => {
      assert.equal(await opens(), "bpc_solo");
    });

    await withTenant({ tenantId: tenant.id }, async () => {
      const client = await prisma.client.create({ data: { tenantId: tenant.id, name: "Unassigned" } });
      await prisma.project.createMany({
        data: [1, 2, 3, 4].map((n) => ({
          tenantId: tenant.id,
          clientId: client.id,
          name: `Job ${n}`,
          status: "production",
        })),
      });
      // The guided example never spends a slot, here as in the job limit.
      await prisma.project.create({
        data: {
          id: `${EXAMPLE_ID_PREFIX}portal-fit`,
          tenantId: tenant.id,
          clientId: client.id,
          name: "Example",
          status: "production",
        },
      });
      await prisma.project.create({
        data: { tenantId: tenant.id, clientId: client.id, name: "Wrapped", status: "COMPLETE" },
      });
    });

    await t.test("four live jobs still fit the plan", async () => {
      assert.equal(await opens(), "bpc_solo");
    });

    await withTenant({ tenantId: tenant.id }, async () => {
      await prisma.membershipInvite.create({
        data: {
          tenantId: tenant.id,
          email: "second@example.com",
          tokenHash: "portal-fit-invite",
          expiresAt: new Date(Date.now() + 60_000),
          invitedByUserId: "owner",
        },
      });
    });

    await t.test("a second person, by open invite, still fits the plan", async () => {
      assert.equal(await opens(), "bpc_solo");
    });

    await t.test("a founder opens the standard configuration: Studio's founding price is not sold", async () => {
      await prismaUnsafe.tenant.update({ where: { id: tenant.id }, data: { foundingGrantedAt: new Date() } });
      assert.equal(await opens(), "bpc_solo");
    });

    await t.test("a self-serve founder who has subscribed opens the standard configuration too", async () => {
      // Subscribing never clears trialEndsAt, which is what marks a self-serve founder.
      const subscribed = await prismaUnsafe.tenant.create({
        data: {
          slug: "portal-fit-founder",
          name: "Portal Fit Founder",
          createdAt: new Date("2026-10-01T00:00:00Z"),
          trialEndsAt: new Date("2026-12-30T00:00:00Z"),
          status: "ACTIVE",
          stripeCustomerId: "cus_portal_fit_founder",
          stripeSubscriptionId: "sub_portal_fit_founder",
        },
      });
      const opened = await withTenant({ tenantId: subscribed.id }, () => portalConfigurationFor(subscribed.id));
      assert.equal(opened, "bpc_solo");
    });
  } finally {
    if (savedMap === undefined) delete process.env.STRIPE_PORTAL_CONFIGURATIONS;
    else process.env.STRIPE_PORTAL_CONFIGURATIONS = savedMap;
    if (savedSingle === undefined) delete process.env.STRIPE_PORTAL_CONFIGURATION_ID;
    else process.env.STRIPE_PORTAL_CONFIGURATION_ID = savedSingle;
    await db.stop();
  }
});
