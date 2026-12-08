/**
 * Today's money on the On set page (lib/todays-money.ts).
 *
 * A producer on set sees what the job spent today, each purchase once, and
 * whether the whole job is over pace while there is still a day to absorb
 * it. "Today" is the workspace's day, not the server's: at 03:00 UTC on the
 * 27th a Chicago workspace is still on the 26th.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";
import { todaysItems, type TodaySources } from "../../lib/todays-money";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

// --- pure ---------------------------------------------------------------------

test("each purchase shows once: a charge with its receipt is the receipt, a settled hot cost is its purchase", () => {
  const sources: TodaySources = {
    receipts: [
      { id: "r1", label: "Filmtools", amountCents: 25_000, day: "2026-09-26" },
      { id: "r_old", label: "Yesterday's lunch", amountCents: 9_000, day: "2026-09-25" },
    ],
    charges: [
      { transactionId: "t1", label: "FILMTOOLS", amountCents: 25_000, day: "2026-09-26", receiptId: "r1" },
      { transactionId: "t2", label: "Home Depot", amountCents: 4_000, day: "2026-09-26", receiptId: null },
    ],
    hotCosts: [
      { id: "h1", label: "Extra C-stands", amountCents: 25_000, day: "2026-09-26", approved: true, settled: true },
      { id: "h2", label: "Grip overtime", amountCents: 18_000, day: "2026-09-26", approved: false, settled: false },
    ],
  };
  assert.deepEqual(todaysItems(sources, "2026-09-26"), [
    { kind: "receipt", label: "Filmtools", amountCents: 25_000 },
    { kind: "hot_cost", label: "Grip overtime", amountCents: 18_000, unapproved: true },
    { kind: "card", label: "Home Depot", amountCents: 4_000 },
  ]);
});

// --- database -----------------------------------------------------------------

let db: Awaited<ReturnType<typeof startDatabase>>;
before(async () => {
  db = await startDatabase();
  if (db) {
    process.env.POSTGRES_PRISMA_URL = db.url;
    process.env.POSTGRES_URL_NON_POOLING = db.url;
  }
});
after(async () => {
  await db?.stop();
});

test("today's spend, the day's budget and an over-pace department, in the workspace's day", async (t) => {
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  const { prisma } = await import("../../lib/prisma");
  const { withTenant } = await import("../../lib/tenant-context");
  const { loadTodaysMoney } = await import("../../lib/todays-money");
  const { syncReceiptActualization } = await import("../../lib/receipt-actualization");

  const tenant = await prisma.tenant.create({ data: { slug: "todays-money", name: "Todays Money" } });
  const tenantId = tenant.id;
  const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);
  const day = (s: string) => new Date(`${s}T00:00:00Z`);
  // 03:00 UTC on the 27th is 22:00 on the 26th in Chicago.
  const now = new Date("2026-09-27T03:00:00Z");

  const project = await as(async () => {
    const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
    const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
    const budget = await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
    const props = await prisma.budgetLineItem.create({
      data: { tenantId, budgetId: budget.id, category: "E", description: "Props", unitRateCents: 10_000, quantity: 1, days: 1, sortOrder: 1 },
    });
    await prisma.budgetLineItem.create({
      data: { tenantId, budgetId: budget.id, category: "G", description: "Grip package", unitRateCents: 290_000, quantity: 1, days: 1, sortOrder: 2 },
    });
    for (const d of ["2026-09-25", "2026-09-26", "2026-09-27"]) {
      await prisma.scheduleDay.create({ data: { tenantId, projectId: project.id, date: day(d), startTime: "07:00" } });
    }
    await prisma.dailyProductionReport.create({ data: { tenantId, projectId: project.id, shootDate: day("2026-09-25"), status: "wrapped" } });
    const today = await prisma.dailyProductionReport.create({ data: { tenantId, projectId: project.id, shootDate: day("2026-09-26") } });

    // Props already paid well past its $100 line: that department is over.
    await prisma.commitmentLedgerEntry.create({
      data: { tenantId, projectId: project.id, sourceType: "manual", sourceId: "props_paid", lifecycleStage: "paid", department: "E", label: "Prop house", amountCents: 30_000 },
    });

    const receipt = await prisma.reimbursableExpense.create({
      data: { tenantId, projectId: project.id, description: "C-stands", vendorName: "Filmtools", amountCents: 25_000, incurredAt: day("2026-09-26"), budgetLineItemId: props.id },
    });
    await syncReceiptActualization(prisma, { tenantId, reimbursableExpenseId: receipt.id });
    // Tomorrow in UTC, so not today in Chicago.
    await prisma.reimbursableExpense.create({
      data: { tenantId, projectId: project.id, description: "Coffee", amountCents: 1_500, incurredAt: day("2026-09-27") },
    });

    await prisma.hotCostEntry.create({
      data: { tenantId, projectId: project.id, dprId: today.id, category: "extra_gear", label: "Extra C-stands", amountCents: 25_000, approved: true, settledByReceiptId: receipt.id },
    });
    await prisma.hotCostEntry.create({
      data: { tenantId, projectId: project.id, dprId: today.id, category: "overtime", label: "Grip overtime", amountCents: 18_000 },
    });

    await prisma.plaidItem.create({ data: { tenantId, itemId: "item_t", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1]) } });
    await prisma.plaidAccount.create({ data: { tenantId, itemId: "item_t", accountId: "acc_t", name: "Card", type: "depository", availableBalance: "5000.00" } });
    await prisma.plaidTransaction.create({ data: { tenantId, accountId: "acc_t", transactionId: "t_stands", date: day("2026-09-26"), name: "FILMTOOLS", amount: "250.00" } });
    await prisma.plaidTransactionReview.create({
      data: { tenantId, transactionId: "t_stands", disposition: "receipt", projectId: project.id, reimbursableExpenseId: receipt.id },
    });
    await prisma.plaidTransaction.create({ data: { tenantId, accountId: "acc_t", transactionId: "t_tape", date: day("2026-09-26"), name: "Tape", merchantName: "Home Depot", amount: "40.00" } });
    const tapeEntry = await prisma.actualizationEntry.create({
      data: { tenantId, projectId: project.id, department: "Bank spend", label: "Bank: Home Depot", estimateCents: 0, actualCents: 4_000, varianceCents: 4_000 },
    });
    await prisma.plaidTransactionReview.create({
      data: { tenantId, transactionId: "t_tape", disposition: "coded", projectId: project.id, actualizationEntryId: tapeEntry.id },
    });
    return project;
  });

  const money = await as(() => loadTodaysMoney(project.id, "America/Chicago", now));
  assert.ok(money);
  assert.equal(money.date, "2026-09-26");
  assert.equal(money.shootDay, 2);
  assert.equal(money.daysTotal, 3);
  assert.deepEqual(
    money.items.map((i) => [i.kind, i.label, i.amountCents]),
    [
      ["receipt", "Filmtools", 25_000],
      ["hot_cost", "Grip overtime", 18_000],
      ["card", "Home Depot", 4_000],
    ],
    "the charge with its receipt and the settled hot cost show once, as the receipt; the coffee is tomorrow",
  );
  assert.equal(money.todayCents, 47_000);
  assert.equal(money.budgetCents, 300_000);
  assert.equal(money.dayBudgetCents, 100_000);
  assert.deepEqual(
    money.overDepartments.map((d) => d.code),
    ["E"],
    "props: $300 paid and the $250 receipt against a $100 line",
  );
  assert.equal(money.overDepartments[0].percentOfEstimate, 550);

  // The Filmtools receipt is deleted. Its charge held no actual of its own
  // (the receipt booked it), so it is not spend until it is coded again,
  // and the C-stands hot cost it settled is on its own again: the purchase
  // still shows once, as the hot cost.
  await as(() => prisma.reimbursableExpense.updateMany({ where: { vendorName: "Filmtools" }, data: { deletedAt: new Date() } }));
  const after = await as(() => loadTodaysMoney(project.id, "America/Chicago", now));
  assert.deepEqual(
    after?.items.map((i) => [i.kind, i.label, i.amountCents]),
    [
      ["hot_cost", "Extra C-stands", 25_000],
      ["hot_cost", "Grip overtime", 18_000],
      ["card", "Home Depot", 4_000],
    ],
  );
});
