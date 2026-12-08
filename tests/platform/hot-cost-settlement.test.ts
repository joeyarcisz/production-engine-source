/**
 * Hot costs, receipts and card charges (lib/hot-cost-match.ts,
 * lib/hot-cost-settlement.ts).
 *
 * A producer logs "extra C-stands, $250" on the day's DPR, snaps the receipt
 * on set, and the card charge lands from the bank. Each used to book its own
 * actual when the day wrapped. The pure half pins when a hot cost is taken to
 * be a booked purchase (same cents, a day before to five after, never a
 * guess). The database half pins that the purchase counts once, that labor
 * hot costs are never matched, and that every match can be undone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { settleHotCosts, type BookedPurchase, type SettlingHotCost } from "../../lib/hot-cost-match";
import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const hot = (id: string, amountCents: number, date: string, settledKey: string | null = null): SettlingHotCost => ({
  id,
  amountCents,
  date: day(date),
  settledKey,
});
const bought = (key: string, amountCents: number, date: string): BookedPurchase => ({ key, amountCents, date: day(date) });

// --- pure ---------------------------------------------------------------------

test("a hot cost is settled by the one same-amount purchase from a day before to five after", () => {
  const h = [hot("h1", 25_000, "2026-09-10")];
  assert.equal(settleHotCosts(h, [bought("receipt:r1", 25_000, "2026-09-09")]).get("h1"), "receipt:r1");
  assert.equal(settleHotCosts(h, [bought("bank:t1", 25_000, "2026-09-15")]).get("h1"), "bank:t1");
  assert.equal(settleHotCosts(h, [bought("receipt:r1", 25_000, "2026-09-08")]).get("h1"), null, "too early");
  assert.equal(settleHotCosts(h, [bought("bank:t1", 25_000, "2026-09-16")]).get("h1"), null, "too late");
  assert.equal(settleHotCosts(h, [bought("receipt:r1", 25_001, "2026-09-10")]).get("h1"), null, "a cent off");
});

test("anything ambiguous stays unsettled: two purchases for one hot cost, or two hot costs for one purchase", () => {
  const two = settleHotCosts([hot("h1", 4_000, "2026-09-10")], [bought("receipt:a", 4_000, "2026-09-10"), bought("bank:b", 4_000, "2026-09-11")]);
  assert.equal(two.get("h1"), null);
  const rivals = settleHotCosts([hot("h1", 4_000, "2026-09-10"), hot("h2", 4_000, "2026-09-11")], [bought("receipt:a", 4_000, "2026-09-10")]);
  assert.deepEqual([rivals.get("h1"), rivals.get("h2")], [null, null]);
});

test("a settlement holds while its purchase is booked, and freeing one can settle the next", () => {
  const held = settleHotCosts([hot("h1", 4_000, "2026-09-10", "receipt:a")], [bought("receipt:a", 4_000, "2026-09-10"), bought("bank:b", 4_000, "2026-09-10")]);
  assert.equal(held.get("h1"), "receipt:a", "a second fit does not unsettle it");
  assert.equal(settleHotCosts([hot("h1", 4_000, "2026-09-10", "receipt:gone")], []).get("h1"), null, "its purchase left the books");
  // h1 holds receipt:a, so h2's only remaining fit is bank:b.
  const chained = settleHotCosts(
    [hot("h1", 4_000, "2026-09-10", "receipt:a"), hot("h2", 4_000, "2026-09-10")],
    [bought("receipt:a", 4_000, "2026-09-10"), bought("bank:b", 4_000, "2026-09-11")],
  );
  assert.equal(chained.get("h2"), "bank:b");
});

// --- database -----------------------------------------------------------------

test("a hot cost, its receipt and its card charge count once, and labor hot costs are never matched", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { materializeDprActualizations } = await import("../../lib/dpr-actualization");
    const { reconcileHotCostActuals } = await import("../../lib/hot-cost-settlement");
    const { syncReceiptActualization } = await import("../../lib/receipt-actualization");
    const finance = await import("../../lib/plaid-finance-db");

    const tenant = await prisma.tenant.create({ data: { slug: "hot-cost-once", name: "Hot Cost Once" } });
    const tenantId = tenant.id;
    const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);
    const daysAgo = (n: number) => {
      const d = new Date(Date.now() - n * 86_400_000);
      return new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);
    };

    const fixture = await as(async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
      const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
      const budget = await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
      const grip = await prisma.budgetLineItem.create({
        data: { tenantId, budgetId: budget.id, category: "E", description: "Grip expendables", sortOrder: 1 },
      });
      const dpr = await prisma.dailyProductionReport.create({ data: { tenantId, projectId: project.id, shootDate: daysAgo(2) } });
      const hotCost = (category: "extra_gear" | "overtime" | "other", label: string, amountCents: number) =>
        prisma.hotCostEntry.create({
          data: { tenantId, projectId: project.id, dprId: dpr.id, category, label, amountCents, approved: true, occurredAt: daysAgo(2) },
        });
      const stands = await hotCost("extra_gear", "Extra C-stands", 25_000);
      const overtime = await hotCost("overtime", "Grip overtime", 18_000);
      const parking = await hotCost("other", "Reshoot parking", 4_000);
      await prisma.dailyProductionReport.update({ where: { id: dpr.id }, data: { status: "wrapped" } });

      await prisma.plaidItem.create({
        data: { tenantId, itemId: "item_h", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1]) },
      });
      await prisma.plaidAccount.create({
        data: { tenantId, itemId: "item_h", accountId: "acc_h", name: "Card", type: "depository", availableBalance: "5000.00" },
      });
      for (const [transactionId, amount] of [["t_ot", "180.00"], ["t_park", "40.00"]] as const) {
        await prisma.plaidTransaction.create({
          data: { tenantId, accountId: "acc_h", transactionId, date: daysAgo(1), name: transactionId, amount },
        });
      }
      return { project, grip, dpr, stands, overtime, parking };
    });
    const actualCents = async () =>
      (await as(() => prisma.actualizationEntry.findMany({ where: { projectId: fixture.project.id } }))).reduce((sum, a) => sum + a.actualCents, 0);
    const hotCostRow = (id: string) => as(() => prisma.hotCostEntry.findFirst({ where: { id } }));

    await t.test("wrap books every approved hot cost once, however often it runs", async () => {
      await as(() => materializeDprActualizations(fixture.dpr.id));
      await as(() => materializeDprActualizations(fixture.dpr.id));
      assert.equal(await actualCents(), 25_000 + 18_000 + 4_000);
    });

    await t.test("the snapped receipt takes the hot cost's place", async () => {
      const receipt = await as(async () => {
        const r = await prisma.reimbursableExpense.create({
          data: { tenantId, projectId: fixture.project.id, description: "C-stands", vendorName: "Filmtools", amountCents: 25_000, incurredAt: daysAgo(2), budgetLineItemId: fixture.grip.id },
        });
        await syncReceiptActualization(prisma, { tenantId, reimbursableExpenseId: r.id });
        return r;
      });
      await as(() => reconcileHotCostActuals(fixture.project.id));
      assert.equal(await actualCents(), 25_000 + 18_000 + 4_000, "counted once, as the receipt");
      assert.equal((await hotCostRow(fixture.stands.id))?.settledByReceiptId, receipt.id);
    });

    await t.test("a coded card charge settles a purchase hot cost but never a labor one", async () => {
      await as(() => finance.codeSpend({ transactionIds: ["t_ot", "t_park"], projectId: fixture.project.id, userId: "user_1" }));
      assert.equal((await hotCostRow(fixture.parking.id))?.settledByTransactionId, "t_park");
      assert.equal((await hotCostRow(fixture.overtime.id))?.settledByTransactionId, null, "overtime is paid through crew pay, not a card");
      // Receipt 250 + overtime hot cost 180 + the $180 charge (a separate purchase) + parking as its charge 40.
      assert.equal(await actualCents(), 25_000 + 18_000 + 18_000 + 4_000);
    });

    await t.test("'not the same purchase' puts the hot cost back on the books for good", async () => {
      await as(() => prisma.hotCostEntry.update({ where: { id: fixture.parking.id }, data: { keepOwnActual: true, settledByTransactionId: null } }));
      await as(() => reconcileHotCostActuals(fixture.project.id));
      await as(() => reconcileHotCostActuals(fixture.project.id));
      assert.equal(await actualCents(), 25_000 + 18_000 + 18_000 + 4_000 + 4_000);
      assert.equal((await hotCostRow(fixture.parking.id))?.settledByTransactionId, null);
    });

    await t.test("when the settling receipt leaves the books, the hot cost books again", async () => {
      const receiptId = (await hotCostRow(fixture.stands.id))!.settledByReceiptId!;
      await as(async () => {
        await prisma.reimbursableExpense.update({ where: { id: receiptId }, data: { deletedAt: new Date() } });
        await syncReceiptActualization(prisma, { tenantId, reimbursableExpenseId: receiptId });
      });
      await as(() => reconcileHotCostActuals(fixture.project.id));
      assert.equal((await hotCostRow(fixture.stands.id))?.settledByReceiptId, null);
      assert.equal(await actualCents(), 25_000 + 18_000 + 18_000 + 4_000 + 4_000);
    });

    await t.test("an unapproved hot cost leaves the books", async () => {
      await as(() => prisma.hotCostEntry.update({ where: { id: fixture.overtime.id }, data: { approved: false } }));
      await as(() => reconcileHotCostActuals(fixture.project.id));
      assert.equal(await actualCents(), 25_000 + 18_000 + 4_000 + 4_000);
    });
  } finally {
    await db.stop();
  }
});
