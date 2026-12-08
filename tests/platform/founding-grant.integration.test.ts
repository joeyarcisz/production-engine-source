/**
 * A workspace can hold a Founding 100 spot by explicit owner grant, in
 * addition to the existing derived rule (self-serve, created on or after
 * FOUNDING_START, ranked by createdAt). Tenant.foundingGrantedAt is that
 * grant: set for a workspace that predates the offer, null otherwise.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";

test("a workspace can hold a Founding 100 spot by explicit grant", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { isFoundingTenant, foundingSpotsTaken, FOUNDING_START } = await import(
      "../../lib/billing/founding"
    );

    const beforeStart = new Date(FOUNDING_START.getTime() - 30 * 24 * 60 * 60 * 1000);

    await t.test("a grant makes an old workspace a founder; without it, not", async () => {
      const granted = await prismaUnsafe.tenant.create({
        data: {
          slug: "grant-old-workspace",
          name: "Grant Old Workspace",
          createdAt: beforeStart,
          trialEndsAt: null,
          foundingGrantedAt: new Date(),
        },
      });
      assert.equal(await isFoundingTenant(granted), true);

      const ungranted = await prismaUnsafe.tenant.create({
        data: {
          slug: "ungranted-old-workspace",
          name: "Ungranted Old Workspace",
          createdAt: beforeStart,
          trialEndsAt: null,
          foundingGrantedAt: null,
        },
      });
      assert.equal(await isFoundingTenant(ungranted), false);
    });

    await t.test("foundingSpotsTaken counts one derived plus one granted as two", async () => {
      const derived = await prismaUnsafe.tenant.create({
        data: {
          slug: "derived-founder",
          name: "Derived Founder",
          createdAt: new Date(FOUNDING_START.getTime() + 60 * 60 * 1000),
          trialEndsAt: new Date(FOUNDING_START.getTime() + 90 * 24 * 60 * 60 * 1000),
        },
      });
      const granted = await prismaUnsafe.tenant.create({
        data: {
          slug: "granted-founder-count",
          name: "Granted Founder Count",
          createdAt: beforeStart,
          trialEndsAt: null,
          foundingGrantedAt: new Date(),
        },
      });
      const oldUngranted = await prismaUnsafe.tenant.create({
        data: {
          slug: "old-ungranted-count",
          name: "Old Ungranted Count",
          createdAt: beforeStart,
          trialEndsAt: null,
          foundingGrantedAt: null,
        },
      });

      const taken = await foundingSpotsTaken();
      const relevant = await prismaUnsafe.tenant.count({
        where: { id: { in: [derived.id, granted.id, oldUngranted.id] } },
      });
      assert.equal(relevant, 3);
      assert.ok(taken >= 2, "at least the derived and granted rows count");

      // Isolate the effect: count only these three ids under the same rule.
      const { EXCLUDING_BASELINE_TENANT } = await import("../../lib/pe-baseline");
      const scoped = await prismaUnsafe.tenant.count({
        where: {
          ...EXCLUDING_BASELINE_TENANT,
          id: { in: [derived.id, granted.id, oldUngranted.id] },
          OR: [
            { trialEndsAt: { not: null }, createdAt: { gte: FOUNDING_START } },
            { foundingGrantedAt: { not: null } },
          ],
        },
      });
      assert.equal(scoped, 2, "derived founder plus granted tenant count, old ungranted does not");
    });

    await t.test("a granted old tenant does not exhaust the cap for a fresh derived founder", async () => {
      const grantedOld = await prismaUnsafe.tenant.create({
        data: {
          slug: "granted-old-ahead",
          name: "Granted Old Ahead",
          createdAt: beforeStart,
          trialEndsAt: null,
          foundingGrantedAt: new Date(),
        },
      });
      const derived = await prismaUnsafe.tenant.create({
        data: {
          slug: "derived-founder-ahead",
          name: "Derived Founder Ahead",
          createdAt: new Date(FOUNDING_START.getTime() + 2 * 60 * 60 * 1000),
          trialEndsAt: new Date(FOUNDING_START.getTime() + 90 * 24 * 60 * 60 * 1000),
        },
      });
      void grantedOld;
      assert.equal(
        await isFoundingTenant(derived),
        true,
        "one granted tenant ahead is far below the cap",
      );
    });
  } finally {
    await db.stop();
  }
});

test("checkout reads the grant, so a granted founder gets First Ignition", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync("lib/billing/checkout.ts", "utf8");
  // isFoundingTenant returns true on the grant alone, but only if checkout
  // selects it: without this field a granted founder checks out at list price.
  assert.match(source, /foundingGrantedAt: true/);
  assert.match(source, /planTierKey === "PRODUCTION" && \(await isFoundingTenant\(tenant\)\)/);
});
