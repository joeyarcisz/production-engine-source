/**
 * Included AI credits expire; bought credits never do. Executed against a
 * real database.
 *
 * The one failure that matters is an expiry reaching a credit somebody bought.
 * Each case below drives the real ledger functions through a path that moves
 * the balance (spend, refund, dispute, a reservation in flight) and checks
 * that only included credits ever expire, and only once a month.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PlanTierKey } from "@prisma/client";

import { startDatabase } from "./helpers/ephemeral-db";

const CREDIT = 100_000;
const DAY = 24 * 60 * 60 * 1000;

test("included credits expire at the end of the following month, in every US time zone", async () => {
  const { includedCreditsExpireAt, lastDayBeforeExpiry } = await import("../../lib/ai/credits");
  const at = (iso: string) => includedCreditsExpireAt(new Date(iso)).toISOString();

  assert.equal(at("2026-10-15T15:00:00Z"), "2026-12-01T12:00:00.000Z");
  // 11 PM Central on October 31 is still October for the customer.
  assert.equal(at("2026-11-01T04:00:00Z"), "2026-12-01T12:00:00.000Z");
  assert.equal(at("2026-11-01T13:00:00Z"), "2027-01-01T12:00:00.000Z");
  assert.equal(at("2026-12-20T00:00:00Z"), "2027-02-01T12:00:00.000Z");

  // Noon UTC on December 1 is already December 1 in Hawaii (UTC-10), so
  // November 30 is the last whole day everywhere in the US.
  const lastDay = lastDayBeforeExpiry(new Date("2026-12-01T12:00:00Z"));
  assert.equal(lastDay.toISOString().slice(0, 10), "2026-11-30");
});

test("included credit expiry against a real database", async (t) => {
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
    const credits = await import("../../lib/ai/credits");
    const { getCreditSummary } = await import("../../lib/billing/credit-summary");

    let n = 0;
    const workspace = async (data: { planTier?: PlanTierKey } = {}) =>
      prismaUnsafe.tenant.create({
        data: {
          slug: `expiry-${(n += 1)}`,
          name: `Expiry ${n}`,
          status: "ACTIVE",
          stripeSubscriptionId: `sub_expiry_${n}`,
          ...data,
        },
      });
    const read = async (tenantId: string) => {
      const row = await prismaUnsafe.tenant.findUniqueOrThrow({ where: { id: tenantId } });
      return { balance: row.aiCreditMicroCents, included: row.aiIncludedMicroCents };
    };
    const expiredRows = (tenantId: string) =>
      withTenant({ tenantId }, () => prisma.aiCreditEntry.findMany({ where: { kind: "EXPIRED" } }));

    /** A paid monthly plan invoice that grants `count` included credits on `arrivedAt`. */
    const included = (tenantId: string, invoiceId: string, count: number, arrivedAt: Date) =>
      credits.grantCredits({
        tenantId,
        kind: "INCLUDED",
        amountMicroCents: count * CREDIT,
        sourceRef: `invoice:${invoiceId}`,
        expiresAt: credits.includedCreditsExpireAt(arrivedAt),
      });
    const pack = (tenantId: string, ref: string, count: number) =>
      credits.grantCredits({ tenantId, kind: "PURCHASE", amountMicroCents: count * CREDIT, sourceRef: `pack:${ref}` });
    /** One call: reserve its worst case, settle to its real cost. */
    const spend = async (tenantId: string, count: number) => {
      const reserved = (count + 1) * CREDIT;
      assert.equal(await credits.reserveCredits(tenantId, reserved), true);
      await credits.settleCredits({ tenantId, reservedMicroCents: reserved, costMicroCents: count * CREDIT, modelId: "test" });
    };

    const october = new Date("2026-10-15T15:00:00Z");
    const stillNovember = new Date("2026-12-01T11:00:00Z");
    const december = new Date("2026-12-02T15:00:00Z");

    await t.test("a pack bought first survives, and only the plan's credits expire", async () => {
      const ws = await workspace();
      await pack(ws.id, "pi_first", 10);
      await included(ws.id, "in_oct", 10, october);
      assert.deepEqual(await read(ws.id), { balance: 20 * CREDIT, included: 10 * CREDIT });

      assert.equal(await credits.expireIncludedCredits(ws.id, stillNovember), 0, "nothing expires before the month turns");
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 10 * CREDIT);
      assert.deepEqual(await read(ws.id), { balance: 10 * CREDIT, included: 0 });
      const rows = await expiredRows(ws.id);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].amountMicroCents, -10 * CREDIT);
      assert.equal(rows[0].sourceRef, "expire:2026-12");
    });

    await t.test("calls spend plan credits first", async () => {
      const ws = await workspace();
      await pack(ws.id, "pi_spend", 10);
      await included(ws.id, "in_spend", 10, october);
      await spend(ws.id, 4);
      assert.deepEqual(await read(ws.id), { balance: 16 * CREDIT, included: 6 * CREDIT });
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 6 * CREDIT);
      assert.deepEqual(await read(ws.id), { balance: 10 * CREDIT, included: 0 });

      const more = await workspace();
      await pack(more.id, "pi_more", 10);
      await included(more.id, "in_more", 10, october);
      await spend(more.id, 15);
      assert.deepEqual(await read(more.id), { balance: 5 * CREDIT, included: 0 });
      assert.equal(await credits.expireIncludedCredits(more.id, december), 0, "the pack credits left are not touched");
      assert.equal((await read(more.id)).balance, 5 * CREDIT);
    });

    await t.test("this month's plan credits are kept while last month's expire", async () => {
      const ws = await workspace();
      await included(ws.id, "in_nov_old", 10, october);
      await included(ws.id, "in_nov_new", 10, new Date("2026-11-15T15:00:00Z"));
      await spend(ws.id, 3);
      assert.equal((await read(ws.id)).included, 17 * CREDIT);
      // The oldest are spent first, so 7 of October's 10 are left to expire.
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 7 * CREDIT);
      assert.deepEqual(await read(ws.id), { balance: 10 * CREDIT, included: 10 * CREDIT });
    });

    await t.test("expiry runs once a month", async () => {
      const ws = await workspace();
      await included(ws.id, "in_once", 10, october);
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 10 * CREDIT);
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 0);
      assert.equal(await credits.expireIncludedCredits(ws.id, new Date(december.getTime() + DAY)), 0);
      assert.equal((await expiredRows(ws.id)).length, 1);
    });

    await t.test("a reservation in flight caps the expiry, and the rest waits a month", async () => {
      const ws = await workspace();
      await included(ws.id, "in_held", 10, october);
      assert.equal(await credits.reserveCredits(ws.id, 6 * CREDIT), true);
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 4 * CREDIT, "only the balance not held can go");
      await credits.settleCredits({ tenantId: ws.id, reservedMicroCents: 6 * CREDIT, costMicroCents: 2 * CREDIT, modelId: "test" });
      assert.deepEqual(await read(ws.id), { balance: 4 * CREDIT, included: 4 * CREDIT });
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 0, "December's expiry already ran");
      assert.equal(await credits.expireIncludedCredits(ws.id, new Date("2027-01-02T15:00:00Z")), 4 * CREDIT);
      assert.deepEqual(await read(ws.id), { balance: 0, included: 0 });
    });

    await t.test("a lost dispute, then a pack, then the month turning takes nothing", async () => {
      const ws = await workspace();
      await included(ws.id, "in_disputed", 10, october);
      assert.equal(await credits.freezeCreditsForDispute(ws.id, "dp_lost"), 10 * CREDIT);
      assert.deepEqual(await read(ws.id), { balance: 0, included: 0 });
      await pack(ws.id, "pi_after_dispute", 10);
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 0);
      assert.equal((await read(ws.id)).balance, 10 * CREDIT);
    });

    await t.test("a won dispute returns credits that never expire", async () => {
      const ws = await workspace();
      await included(ws.id, "in_won", 10, october);
      await credits.freezeCreditsForDispute(ws.id, "dp_won");
      assert.equal(await credits.releaseDisputeFreeze(ws.id, "dp_won"), 10 * CREDIT);
      assert.deepEqual(await read(ws.id), { balance: 10 * CREDIT, included: 0 });
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 0);
    });

    await t.test("a pack refund leaves no more plan credit than the balance holds", async () => {
      const ws = await workspace();
      await pack(ws.id, "pi_refunded", 10);
      await included(ws.id, "in_with_refund", 10, october);
      assert.equal(await credits.reserveCredits(ws.id, 15 * CREDIT), true);
      assert.equal(
        await credits.takeBackRefundedCredits(ws.id, "ch_pack", 1000, { paymentIntentId: "pi_refunded", amountCents: 1000 }),
        5 * CREDIT,
      );
      assert.deepEqual(await read(ws.id), { balance: 0, included: 0 });
      await credits.returnCredits(ws.id, 15 * CREDIT);
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 0);
      assert.equal((await read(ws.id)).balance, 15 * CREDIT);
    });

    await t.test("a plan refund takes back the plan's own credits first", async () => {
      const ws = await workspace();
      await pack(ws.id, "pi_kept", 10);
      await included(ws.id, "in_refunded", 10, october);
      assert.equal(await credits.takeBackRefundedCredits(ws.id, "ch_plan", 600), 6 * CREDIT);
      assert.deepEqual(await read(ws.id), { balance: 14 * CREDIT, included: 4 * CREDIT });
      assert.equal(await credits.expireIncludedCredits(ws.id, december), 4 * CREDIT);
      assert.equal((await read(ws.id)).balance, 10 * CREDIT, "the pack is whole");
    });

    await t.test("plan credits granted before expiry existed never expire", async () => {
      const ws = await workspace();
      await credits.grantCredits({ tenantId: ws.id, kind: "INCLUDED", amountMicroCents: 10 * CREDIT, sourceRef: "invoice:in_legacy" });
      assert.deepEqual(await read(ws.id), { balance: 10 * CREDIT, included: 0 });
      assert.equal(await credits.expireIncludedCredits(ws.id, new Date("2027-06-01T15:00:00Z")), 0);
    });

    await t.test("a yearly plan's months expire from their due dates and are not paid out late", async () => {
      const ws = await workspace();
      const line = { priceId: "price_year", periodStartSeconds: 0, periodEndSeconds: 365 * 24 * 60 * 60 };
      const first = await credits.grantIncludedCredits({
        tenantId: ws.id,
        invoiceId: "in_year",
        billingReason: "subscription_create",
        amountPaidCents: 400_000,
        planTier: "PRODUCTION",
        line,
      });
      assert.equal(first, 150 * CREDIT);
      const anchor = await withTenant({ tenantId: ws.id }, () =>
        prisma.aiCreditEntry.findFirstOrThrow({ where: { sourceRef: "invoice:in_year:month:1" } }),
      );
      assert.ok(anchor.expiresAt, "a new year's first month expires");
      const tenant = { id: ws.id, status: "ACTIVE", stripeSubscriptionId: ws.stripeSubscriptionId };
      const later = new Date(anchor.createdAt.getTime() + 150 * DAY);

      const granted = await credits.ensureYearlyCreditsCurrent(tenant, later);
      const months = await withTenant({ tenantId: ws.id }, () =>
        prisma.aiCreditEntry.findMany({
          where: { sourceRef: { startsWith: "invoice:in_year:month:" } },
          select: { sourceRef: true, expiresAt: true },
        }),
      );
      for (const month of months) {
        assert.ok(month.expiresAt && month.expiresAt > anchor.createdAt);
      }
      const paidLate = months.filter((m) => m.sourceRef !== "invoice:in_year:month:1");
      // Months 2 to 6 came due; only those whose window is still open at day 150 are paid.
      for (const month of paidLate) {
        assert.ok(month.expiresAt! > later, `${month.sourceRef} was paid after it would have expired`);
      }
      assert.ok(paidLate.length >= 1 && paidLate.length < 5, `paid ${paidLate.length} of 5 late months`);
      assert.equal(granted, paidLate.length * 150 * CREDIT);
      assert.equal((await read(ws.id)).included, (1 + paidLate.length) * 150 * CREDIT);
    });

    await t.test("Plan & Billing expires what is due and names the next expiry", async () => {
      const ws = await workspace({ planTier: "PRODUCTION" });
      await pack(ws.id, "pi_card", 10);
      await included(ws.id, "in_card_old", 10, october);
      await included(ws.id, "in_card_new", 20, new Date("2026-11-15T15:00:00Z"));
      const summary = await withTenant({ tenantId: ws.id }, () => getCreditSummary(ws.id, december));
      assert.ok(summary);
      assert.equal(summary.balanceCredits, 30);
      assert.deepEqual(summary.soonestExpiry, { credits: 20, lastDay: "2026-12-31" });
      assert.equal(summary.recent[0].label, "Plan credits expired");
      assert.equal(summary.recent[0].credits, -10);
    });
  } finally {
    await db.stop();
  }
});
