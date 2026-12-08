/**
 * Receipts and card charges (lib/plaid-finance.ts, lib/plaid-finance-db.ts).
 *
 * A producer on set snaps a receipt, and the same purchase shows up in the
 * bank feed a day or three later. Both used to be able to land in a project's
 * actuals. The pure half pins how a receipt finds its charge (same cents, a
 * day before to five after, the merchant breaking ties, never a guess) and how
 * a bank category finds a budget line. The database half pins that a linked
 * pair counts once, whichever arrived first, and that the missing-receipt list
 * is the project's charges with no receipt.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import {
  budgetLineForBankCategory,
  chargesForReceipt,
  merchantsAgree,
  pickChargeForReceipt,
  type ChargeLike,
} from "../../lib/plaid-finance";
import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const charge = (transactionId: string, amountCents: number, date: string, merchantName: string | null = null): ChargeLike => ({
  transactionId,
  amountCents,
  date: day(date),
  merchantName,
  name: merchantName ?? transactionId,
});

// --- pure ---------------------------------------------------------------------

test("a receipt's charge is the same cents from a day before to five days after", () => {
  const receipt = { id: "r", amountCents: 8_412, date: day("2026-09-10"), vendorName: "Home Depot" };
  const hits = chargesForReceipt(receipt, [
    charge("before_2", 8_412, "2026-09-08"),
    charge("before_1", 8_412, "2026-09-09"),
    charge("after_5", 8_412, "2026-09-15"),
    charge("after_6", 8_412, "2026-09-16"),
    charge("other_cents", 8_413, "2026-09-10"),
  ]);
  assert.deepEqual(hits.map((c) => c.transactionId), ["before_1", "after_5"]);
});

test("one charge in the window is the match; several are told apart only by the merchant", () => {
  const shell = { id: "r1", amountCents: 4_000, date: day("2026-09-10"), vendorName: "Shell Oil 5712" };
  const pair = [charge("gas_shell", 4_000, "2026-09-11", "Shell"), charge("gas_chevron", 4_000, "2026-09-11", "Chevron")];
  assert.equal(pickChargeForReceipt(shell, [pair[0]])?.transactionId, "gas_shell");
  assert.equal(pickChargeForReceipt(shell, pair)?.transactionId, "gas_shell", "the vendor names the charge");
  assert.equal(
    pickChargeForReceipt({ ...shell, vendorName: "Mobil" }, pair),
    null,
    "two same-amount charges and no merchant agreement stay a question",
  );
  assert.equal(pickChargeForReceipt({ ...shell, vendorName: null }, pair), null, "no vendor, no guess");
  assert.equal(merchantsAgree("THE HOME DEPOT #6512", { merchantName: "Home Depot", name: "x" }), true);
});

test("a bank category finds the budget line that names it, then the usual AICP letter", () => {
  const lines = [
    { id: "craft", category: "B", description: "Craft service", sortOrder: 5 },
    { id: "a_first", category: "A", description: "Production coordinator", sortOrder: 1 },
    { id: "fuel", category: "D", description: "Fuel and mileage", sortOrder: 2 },
    { id: "hotel", category: "D", description: "Hotel", sortOrder: 3 },
  ];
  assert.equal(budgetLineForBankCategory("FOOD_AND_DRINK", lines)?.id, "craft", "craft service wherever it sits");
  assert.equal(budgetLineForBankCategory("TRANSPORTATION", lines)?.id, "fuel");
  assert.equal(budgetLineForBankCategory("TRAVEL", lines)?.id, "hotel");
  assert.equal(budgetLineForBankCategory("GENERAL_SERVICES", lines), null, "no I line, no guess");
  assert.equal(
    budgetLineForBankCategory("FOOD_AND_DRINK", lines.filter((l) => l.id !== "craft"))?.id,
    "a_first",
    "falls back to the first line under the usual letter",
  );
  assert.equal(budgetLineForBankCategory(null, lines), null);
  assert.equal(budgetLineForBankCategory("LOAN_PAYMENTS", lines), null);
});

// --- database -------------------------------------------------------------------

test("a receipt and its card charge count once, whichever arrived first", async (t) => {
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

    const tenant = await prisma.tenant.create({ data: { slug: "bank-receipts", name: "Bank Receipts" } });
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
      const budget = await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
      const expendables = await prisma.budgetLineItem.create({
        data: { tenantId, budgetId: budget.id, category: "E", description: "Expendables", sortOrder: 1 },
      });
      const fuel = await prisma.budgetLineItem.create({
        data: { tenantId, budgetId: budget.id, category: "D", description: "Fuel", sortOrder: 2 },
      });
      await prisma.plaidItem.create({
        data: { tenantId, itemId: "item_r", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1]) },
      });
      await prisma.plaidAccount.create({
        data: { tenantId, itemId: "item_r", accountId: "acc_r", name: "Card", type: "depository", availableBalance: "5000.00" },
      });
      const txn = (transactionId: string, amount: string, date: Date, extra: Record<string, unknown> = {}) =>
        prisma.plaidTransaction.create({
          data: { tenantId, accountId: "acc_r", transactionId, date, name: transactionId, amount, ...extra },
        });
      await txn("c_depot", "84.12", daysAgo(1), { merchantName: "The Home Depot", category: "HOME_IMPROVEMENT" });
      await txn("c_shell", "40.00", daysAgo(1), { merchantName: "Shell", category: "TRANSPORTATION" });
      await txn("c_chevron", "40.00", daysAgo(1), { merchantName: "Chevron", category: "TRANSPORTATION" });
      await txn("c_pending", "12.00", daysAgo(0), { merchantName: "Starbucks", category: "FOOD_AND_DRINK", pending: true });
      return { project, expendables, fuel };
    });
    const receipt = (amountCents: number, vendorName: string | null, extra: Record<string, unknown> = {}) =>
      as(() =>
        prisma.reimbursableExpense.create({
          data: { tenantId, projectId: fixture.project.id, description: vendorName ?? "receipt", amountCents, vendorName, incurredAt: daysAgo(1), ...extra },
        }),
      );
    const actuals = () => as(() => prisma.actualizationEntry.findMany({ where: { projectId: fixture.project.id } }));

    await t.test("the inbox guesses the budget line from the bank category", async () => {
      const { rows } = await as(() => finance.listUncodedSpend());
      assert.equal(rows.find((r) => r.transactionId === "c_shell")?.suggestedBudgetLine?.id, fixture.fuel.id);
      assert.equal(rows.find((r) => r.transactionId === "c_depot")?.suggestedBudgetLine?.id, fixture.expendables.id);
    });

    await t.test("charge coded first, receipt second: the receipt replaces the charge's actual and takes its line", async () => {
      await as(() =>
        finance.codeSpend({ transactionIds: ["c_depot"], projectId: fixture.project.id, budgetLineItemId: fixture.expendables.id, userId: "user_1" }),
      );
      assert.deepEqual((await actuals()).map((a) => a.actualCents), [8_412]);

      const depot = await receipt(8_412, "Home Depot");
      assert.equal(await as(() => finance.autoLinkReceipt(depot.id, "user_1")), "c_depot");
      const after = await actuals();
      assert.deepEqual(after.map((a) => [a.actualCents, a.reimbursableExpenseId, a.budgetLineItemId]), [[8_412, depot.id, fixture.expendables.id]], "counted once, as the receipt");
      await assert.rejects(
        as(() => finance.codeSpend({ transactionIds: ["c_depot"], projectId: fixture.project.id, userId: "user_1" })),
        /already on the books through its receipt/,
      );
      assert.ok(!(await as(() => finance.listUncodedSpend())).rows.some((r) => r.transactionId === "c_depot"));
      assert.equal((await as(() => finance.projectBankActivity(fixture.project.id))).withReceipt, 1);
      assert.equal((await as(() => finance.projectBankActivity(fixture.project.id))).onSet, true, "an active project can snap its receipts on set");
    });

    await t.test("two same-amount charges: the vendor decides, and no vendor means the producer does", async () => {
      const unknown = await receipt(4_000, null);
      assert.equal(await as(() => finance.autoLinkReceipt(unknown.id, null)), null);
      const { rows } = await as(() => finance.listUncodedSpend());
      for (const id of ["c_shell", "c_chevron"]) {
        assert.ok(rows.find((r) => r.transactionId === id)?.receipts.some((r) => r.id === unknown.id), `${id} offers the receipt`);
      }
      const shell = await receipt(4_000, "Shell");
      assert.equal(await as(() => finance.autoLinkReceipt(shell.id, null)), "c_shell");
      // With Shell taken, the vendorless receipt has one charge left and links on the next pass.
      assert.equal(await as(() => finance.autoLinkRecentReceipts()), 1);
      const link = await as(() => prisma.plaidTransactionReview.findFirst({ where: { transactionId: "c_chevron" } }));
      assert.equal(link?.reimbursableExpenseId, unknown.id);
    });

    await t.test("a pending charge is never linked, and it is on the missing-receipt list", async () => {
      const coffee = await receipt(1_200, "Starbucks", { incurredAt: daysAgo(0) });
      assert.equal(await as(() => finance.autoLinkReceipt(coffee.id, null)), null, "Plaid re-ids it when it posts");
      const missing = await as(() => finance.listMissingReceipts(fixture.project.id));
      assert.deepEqual(missing.rows.map((r) => [r.transactionId, r.why]), [["c_pending", "shoot"]]);
      assert.equal(missing.totalCents, 1_200);
    });

    await t.test("deleting the receipt puts its charge back in the inbox; unlinking does too", async () => {
      const link = await as(() => prisma.plaidTransactionReview.findFirst({ where: { transactionId: "c_shell" } }));
      await as(() => prisma.reimbursableExpense.update({ where: { id: link!.reimbursableExpenseId! }, data: { deletedAt: new Date() } }));
      assert.ok((await as(() => finance.listUncodedSpend())).rows.some((r) => r.transactionId === "c_shell"));
      assert.ok((await as(() => finance.listMissingReceipts(fixture.project.id))).rows.some((r) => r.transactionId === "c_shell"));

      await as(() => finance.unlinkReceipt("c_chevron"));
      assert.ok((await as(() => finance.listUncodedSpend())).rows.some((r) => r.transactionId === "c_chevron"));
    });

    await t.test("an explicit link from the charge's row insists on the charge's amount", async () => {
      const slip = await receipt(3_500, "Chevron");
      await assert.rejects(
        as(() => finance.linkReceiptToCharge({ transactionId: "c_chevron", reimbursableExpenseId: slip.id, userId: "user_1", requireSameAmount: true })),
        /card charge was \$40\.00/,
      );
    });

    await t.test("a receipt with no budget line never drops the charge's spend, and an unlink sticks", async () => {
      await as(() =>
        prisma.plaidTransaction.create({
          data: { tenantId, accountId: "acc_r", transactionId: "c_tape", date: daysAgo(2), name: "c_tape", amount: "25.00", merchantName: "Filmtools" },
        }),
      );
      const tape = await receipt(2_500, "Filmtools", { incurredAt: daysAgo(2) });
      assert.equal(await as(() => finance.autoLinkReceipt(tape.id, null)), "c_tape");
      assert.ok((await as(() => finance.listUncodedSpend())).rows.some((r) => r.transactionId === "c_tape"), "nothing books it yet, so it still needs coding");

      await as(() => finance.codeSpend({ transactionIds: ["c_tape"], projectId: fixture.project.id, userId: "user_1" }));
      const booked = (await actuals()).filter((a) => a.actualCents === 2_500);
      assert.equal(booked.length, 1, "counted once, as the charge");
      assert.equal(booked[0].reimbursableExpenseId, null);
      const review = await as(() => prisma.plaidTransactionReview.findFirst({ where: { transactionId: "c_tape" } }));
      assert.equal(review?.reimbursableExpenseId, tape.id, "coding keeps the link");
      assert.ok(!(await as(() => finance.listUncodedSpend())).rows.some((r) => r.transactionId === "c_tape"));

      await as(() => finance.unlinkReceipt("c_tape"));
      assert.equal((await actuals()).filter((a) => a.actualCents === 2_500).length, 1, "unlinking keeps the charge's coding");
      await as(() => finance.autoLinkRecentReceipts());
      const after = await as(() => prisma.plaidTransactionReview.findFirst({ where: { transactionId: "c_tape" } }));
      assert.equal(after?.disposition, "coded");
      assert.equal(after?.reimbursableExpenseId, null, "a sync never relinks an unlinked pair");
    });

    await t.test("a coded charge linked to a line-less receipt on another project keeps its actual", async () => {
      const other = await as(() => prisma.project.create({ data: { tenantId, clientId: fixture.project.clientId, name: "Other" } }));
      await as(() =>
        prisma.plaidTransaction.create({
          data: { tenantId, accountId: "acc_r", transactionId: "c_van", date: daysAgo(3), name: "c_van", amount: "310.00", merchantName: "Enterprise" },
        }),
      );
      await as(() => finance.codeSpend({ transactionIds: ["c_van"], projectId: fixture.project.id, budgetLineItemId: fixture.fuel.id, userId: "user_1" }));
      const van = await as(() =>
        prisma.reimbursableExpense.create({
          data: { tenantId, projectId: other.id, description: "van", amountCents: 31_000, vendorName: "Enterprise", incurredAt: daysAgo(3) },
        }),
      );
      await as(() => finance.linkReceiptToCharge({ transactionId: "c_van", reimbursableExpenseId: van.id, userId: "user_1" }));
      const kept = await actuals();
      assert.deepEqual(kept.filter((a) => a.actualCents === 31_000).map((a) => a.budgetLineItemId), [fixture.fuel.id]);
      const onOther = await as(() => prisma.actualizationEntry.findMany({ where: { projectId: other.id } }));
      assert.equal(onOther.length, 0);
      await as(() => prisma.project.update({ where: { id: other.id }, data: { status: "COMPLETE" } }));
      assert.equal((await as(() => finance.projectBankActivity(other.id))).onSet, false, "On set lists active projects only");
    });
  } finally {
    await db.stop();
  }
});
