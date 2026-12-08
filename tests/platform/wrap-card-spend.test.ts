/**
 * Card spend at wrap (lib/wrap-card-spend.ts).
 *
 * Before a job closes, wrap lists what the bank and the shoot days still
 * leave open: charges on the job with no receipt and no note, charges from
 * the shoot days nobody sorted, and hot costs nobody approved. The pure half
 * pins the wording and where each item sends the producer; the database half
 * pins the counts, and that a noted charge is settled rather than open.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { wrapCardSpendItems, type WrapCardSpend } from "../../lib/wrap-card-spend";
import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

const clear: WrapCardSpend = {
  bankConnected: true,
  noReceipt: { count: 0, cents: 0 },
  unsorted: { count: 0, cents: 0 },
  noted: 0,
  unapprovedHotCosts: { count: 0, cents: 0 },
  onSet: true,
};

test("nothing open means no items", () => {
  assert.deepEqual(wrapCardSpendItems("p1", clear), []);
});

test("each open item says how much and sends the producer where it is fixed", () => {
  const items = wrapCardSpendItems("p1", {
    ...clear,
    unsorted: { count: 1, cents: 3_600 },
    noReceipt: { count: 2, cents: 7_250 },
    unapprovedHotCosts: { count: 1, cents: 18_000 },
  });
  assert.deepEqual(
    items.map((i) => [i.key, i.text, i.href, i.action]),
    [
      ["unsorted", "1 card charge from the shoot days, $36.00, not sorted to a job yet.", "/app/on-set?project=p1", "Sort it on set"],
      ["no_receipt", "2 card charges on this job, $72.50, with no receipt and no note saying why.", "/app/on-set?project=p1", "Snap or note them on set"],
      ["hot_costs", "1 hot cost, $180.00, not approved, so not on the books.", "/app/production/projects/p1/shoot/hot-costs", "Review hot costs"],
    ],
  );
});

test("a job On set no longer lists sends charges to the bank inbox and the budget instead", () => {
  const items = wrapCardSpendItems("p1", { ...clear, onSet: false, unsorted: { count: 1, cents: 100 }, noReceipt: { count: 1, cents: 100 } });
  assert.deepEqual(
    items.map((i) => i.href),
    ["/app/financials/bank", "/app/production/projects/p1?tab=budget&panel=build"],
  );
});

test("wrap counts the job's open card spend, and a noted charge is settled", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const finance = await import("../../lib/plaid-finance-db");
    const { loadWrapCardSpend } = await import("../../lib/wrap-card-spend");

    const tenant = await prisma.tenant.create({ data: { slug: "wrap-card-spend", name: "Wrap Card Spend" } });
    const tenantId = tenant.id;
    const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);
    const daysAgo = (n: number) => {
      const d = new Date(Date.now() - n * 86_400_000);
      return new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);
    };

    const project = await as(async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
      const project = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Spot", status: "wrap", startDate: daysAgo(4), endDate: daysAgo(1) },
      });
      const dpr = await prisma.dailyProductionReport.create({ data: { tenantId, projectId: project.id, shootDate: daysAgo(2) } });
      await prisma.hotCostEntry.create({
        data: { tenantId, projectId: project.id, dprId: dpr.id, category: "overtime", label: "Grip overtime", amountCents: 18_000, occurredAt: daysAgo(2) },
      });
      await prisma.hotCostEntry.create({
        data: { tenantId, projectId: project.id, dprId: dpr.id, category: "extra_gear", label: "Sandbags", amountCents: 7_500, approved: true, occurredAt: daysAgo(2) },
      });
      return project;
    });

    // No bank yet: only the hot cost is read, and nothing claims the charges are clear.
    const before = await as(() => loadWrapCardSpend(project.id));
    assert.equal(before.bankConnected, false);
    assert.deepEqual(before.unapprovedHotCosts, { count: 1, cents: 18_000 });

    await as(async () => {
      await prisma.plaidItem.create({
        data: { tenantId, itemId: "item_w", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1]) },
      });
      await prisma.plaidAccount.create({
        data: { tenantId, itemId: "item_w", accountId: "acc_w", name: "Card", type: "depository", availableBalance: "5000.00" },
      });
      for (const [transactionId, amount] of [["c_tape", "32.50"], ["c_park", "18.00"], ["c_lunch", "22.00"]] as const) {
        await prisma.plaidTransaction.create({
          data: { tenantId, accountId: "acc_w", transactionId, date: daysAgo(2), name: transactionId, amount },
        });
      }
    });
    await as(() => finance.codeSpend({ transactionIds: ["c_tape", "c_park"], projectId: project.id, userId: "user_1" }));
    await as(() => finance.recordNoReceipt({ transactionId: "c_park", projectId: project.id, note: "Parking app", userId: "user_1" }));

    const spend = await as(() => loadWrapCardSpend(project.id));
    assert.equal(spend.bankConnected, true);
    assert.deepEqual(spend.noReceipt, { count: 1, cents: 3_250 }, "the tape; the parking has its note");
    assert.deepEqual(spend.unsorted, { count: 1, cents: 2_200 }, "lunch, dated in the shoot, sorted to no job");
    assert.equal(spend.noted, 1);
    assert.equal(spend.onSet, true, "a job in wrap is still on On set");

    // A charge from well before the bank inbox's 180-day window still counts:
    // a long job must not read as having every receipt.
    await as(() =>
      prisma.plaidTransaction.create({
        data: { tenantId, accountId: "acc_w", transactionId: "c_old", date: daysAgo(200), name: "c_old", amount: "50.00" },
      }),
    );
    await as(() => finance.codeSpend({ transactionIds: ["c_old"], projectId: project.id, userId: "user_1" }));
    assert.deepEqual((await as(() => loadWrapCardSpend(project.id))).noReceipt, { count: 2, cents: 3_250 + 5_000 });
  } finally {
    await db.stop();
  }
});
