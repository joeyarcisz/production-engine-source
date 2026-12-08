/**
 * A card charge with no receipt to snap (lib/plaid-finance-db.ts
 * recordNoReceipt, clearNoReceipt).
 *
 * On set lists this job's card charges with no receipt. A parking app or a
 * pump that printed nothing never gives one, so the producer writes why
 * instead: the charge goes on the job's books if it was not there, leaves the
 * no-receipt list, and keeps the note for the accountant. A receipt that turns
 * up later, or marking the charge personal, clears the note.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

test("a charge with no receipt takes a note, goes on the job's books once, and leaves the no-receipt list", async (t) => {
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

    const tenant = await prisma.tenant.create({ data: { slug: "charge-no-receipt", name: "Charge No Receipt" } });
    const tenantId = tenant.id;
    const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);
    const daysAgo = (n: number) => {
      const d = new Date(Date.now() - n * 86_400_000);
      return new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);
    };

    const fixture = await as(async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
      const project = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Spot", startDate: daysAgo(4), endDate: daysAgo(-1) },
      });
      const other = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Other job" } });
      const budget = await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
      const transport = await prisma.budgetLineItem.create({
        data: { tenantId, budgetId: budget.id, category: "D", description: "Parking and fuel", sortOrder: 1 },
      });
      await prisma.plaidItem.create({
        data: { tenantId, itemId: "item_n", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1]) },
      });
      await prisma.plaidAccount.create({
        data: { tenantId, itemId: "item_n", accountId: "acc_n", name: "Card", type: "depository", availableBalance: "5000.00" },
      });
      for (const [transactionId, amount] of [
        ["c_park", "18.00"],
        ["c_tape", "32.50"],
        ["c_lunch", "22.00"],
        ["c_other", "60.00"],
      ] as const) {
        await prisma.plaidTransaction.create({
          data: { tenantId, accountId: "acc_n", transactionId, date: daysAgo(1), name: transactionId, amount },
        });
      }
      return { project, other, transport };
    });
    const missing = async () =>
      (await as(() => finance.listMissingReceipts(fixture.project.id))).rows.map((r) => `${r.transactionId}:${r.why}`).sort();
    const actualCents = async () =>
      (await as(() => prisma.actualizationEntry.findMany({ where: { projectId: fixture.project.id } }))).reduce(
        (sum, a) => sum + a.actualCents,
        0,
      );
    const review = (transactionId: string) => as(() => prisma.plaidTransactionReview.findFirst({ where: { transactionId } }));

    await as(() => finance.codeSpend({ transactionIds: ["c_tape"], projectId: fixture.project.id, userId: "user_1" }));
    await as(() => finance.codeSpend({ transactionIds: ["c_other"], projectId: fixture.other.id, userId: "user_1" }));
    assert.deepEqual(await missing(), ["c_lunch:shoot", "c_park:shoot", "c_tape:coded"]);
    assert.equal(await actualCents(), 3_250);

    await t.test("an unsorted shoot-day charge goes on the job's books with its note", async () => {
      const result = await as(() =>
        finance.recordNoReceipt({
          transactionId: "c_park",
          projectId: fixture.project.id,
          budgetLineItemId: fixture.transport.id,
          note: "  Grip truck parking, paid in the app  ",
          userId: "user_1",
        }),
      );
      assert.deepEqual(result, { coded: true });
      assert.equal(await actualCents(), 3_250 + 1_800);
      const row = await review("c_park");
      assert.equal(row?.disposition, "coded");
      assert.equal(row?.budgetLineItemId, fixture.transport.id);
      assert.equal(row?.noReceiptNote, "Grip truck parking, paid in the app");
      assert.deepEqual(await missing(), ["c_lunch:shoot", "c_tape:coded"]);
      const activity = await as(() => finance.projectBankActivity(fixture.project.id));
      assert.equal(activity.coded.find((c) => c.transactionId === "c_park")?.noReceiptNote, "Grip truck parking, paid in the app");
    });

    await t.test("a charge already on the job keeps its one actual and just takes the note", async () => {
      assert.deepEqual(
        await as(() =>
          finance.recordNoReceipt({ transactionId: "c_tape", projectId: fixture.project.id, note: "Receipt lost on set", userId: "user_1" }),
        ),
        { coded: false },
      );
      assert.equal(await actualCents(), 3_250 + 1_800);
      assert.deepEqual(await missing(), ["c_lunch:shoot"]);
    });

    await t.test("a blank note, another job's charge and a personal one are refused", async () => {
      const refuse = (transactionId: string, note: string) =>
        assert.rejects(() => as(() => finance.recordNoReceipt({ transactionId, projectId: fixture.project.id, note, userId: "user_1" })));
      await refuse("c_lunch", "   ");
      await refuse("c_other", "Not ours");
      await as(() => finance.setSpendDisposition({ transactionIds: ["c_lunch"], disposition: "personal", userId: "user_1" }));
      await refuse("c_lunch", "Lunch");
      assert.equal((await review("c_other"))?.noReceiptNote, null);
      assert.deepEqual(await missing(), []);
    });

    await t.test("clearing the note asks for the receipt again", async () => {
      await as(() => finance.clearNoReceipt("c_tape"));
      assert.equal((await review("c_tape"))?.noReceiptNote, null);
      assert.deepEqual(await missing(), ["c_tape:coded"]);
    });

    await t.test("a receipt that turns up clears the note, and so does marking the charge personal", async () => {
      const receipt = await as(() =>
        prisma.reimbursableExpense.create({
          data: { tenantId, projectId: fixture.project.id, description: "Parking", amountCents: 1_800, incurredAt: daysAgo(1) },
        }),
      );
      await as(() => finance.linkReceiptToCharge({ transactionId: "c_park", reimbursableExpenseId: receipt.id, userId: "user_1" }));
      assert.equal((await review("c_park"))?.noReceiptNote, null);

      await as(() => finance.recordNoReceipt({ transactionId: "c_tape", projectId: fixture.project.id, note: "Lost", userId: "user_1" }));
      await as(() => finance.setSpendDisposition({ transactionIds: ["c_tape"], disposition: "personal", userId: "user_1" }));
      const tape = await review("c_tape");
      assert.equal(tape?.noReceiptNote, null);
      assert.equal(tape?.actualizationEntryId, null);
    });
  } finally {
    await db.stop();
  }
});
