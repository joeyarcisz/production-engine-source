/**
 * Receipts a crew member paid out of pocket (lib/crew-owed.ts, and the
 * guards in lib/plaid-finance-db.ts).
 *
 * A PA buys ice on their own card. The receipt is the job's spend, and the job
 * owes the PA back. This pins that the owed list groups by person and totals
 * what is still owed, that "paid back" settles only this job's out-of-pocket
 * receipts and can be undone, and that such a receipt is never tied to a
 * same-amount company card charge, which would be a different purchase.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

test("crew out-of-pocket receipts are owed back, paid back once, and never matched to a company charge", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const owed = await import("../../lib/crew-owed");
    const finance = await import("../../lib/plaid-finance-db");
    const { syncReceiptActualization } = await import("../../lib/receipt-actualization");

    const tenant = await prisma.tenant.create({ data: { slug: "crew-out-of-pocket", name: "Crew Out Of Pocket" } });
    const tenantId = tenant.id;
    const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);
    const daysAgo = (n: number) => {
      const d = new Date(Date.now() - n * 86_400_000);
      return new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);
    };

    const f = await as(async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
      const project = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Spot", startDate: daysAgo(3), endDate: daysAgo(-1) },
      });
      const other = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Other job" } });
      const budget = await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
      const craft = await prisma.budgetLineItem.create({
        data: { tenantId, budgetId: budget.id, category: "E", description: "Craft service", sortOrder: 1 },
      });
      const jordan = await prisma.projectCrew.create({ data: { tenantId, projectId: project.id, name: "Jordan Lee", role: "PA" } });
      const receipt = (projectId: string, description: string, amountCents: number, paidBy: { name?: string; crewId?: string } = {}) =>
        prisma.reimbursableExpense.create({
          data: {
            tenantId,
            projectId,
            description,
            amountCents,
            incurredAt: daysAgo(1),
            budgetLineItemId: projectId === project.id ? craft.id : null,
            paidByName: paidBy.name ?? null,
            paidByProjectCrewId: paidBy.crewId ?? null,
          },
        });
      const ice = await receipt(project.id, "Ice", 4_000, { name: "Jordan Lee", crewId: jordan.id });
      const water = await receipt(project.id, "Water", 2_550, { name: "Jordan Lee", crewId: jordan.id });
      const batteries = await receipt(project.id, "Batteries", 1_800, { name: "  sam   ortiz " });
      const tape = await receipt(project.id, "Tape", 1_200, { name: "Sam Ortiz" });
      const company = await receipt(project.id, "Gaff tape", 4_000);
      const elsewhere = await receipt(other.id, "Parking", 1_500, { name: "Jordan Lee" });
      for (const r of [ice, company]) await syncReceiptActualization(prisma, { tenantId, reimbursableExpenseId: r.id });

      await prisma.plaidItem.create({
        data: { tenantId, itemId: "item_c", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1]) },
      });
      await prisma.plaidAccount.create({
        data: { tenantId, itemId: "item_c", accountId: "acc_c", name: "Card", type: "depository", availableBalance: "5000.00" },
      });
      // One company charge for $40: the company's gaff tape, not Jordan's ice.
      await prisma.plaidTransaction.create({
        data: { tenantId, accountId: "acc_c", transactionId: "c_40", date: daysAgo(1), name: "c_40", amount: "40.00" },
      });
      return { project, other, jordan, ice, water, batteries, tape, company, elsewhere };
    });

    await t.test("the owed list groups by person and totals what is still owed", async () => {
      const list = await as(() => owed.listOwedToCrew(f.project.id));
      assert.deepEqual(
        list.map((p) => [p.name, p.totalCents, p.receipts.length]),
        [
          ["Jordan Lee", 6_550, 2],
          ["sam   ortiz", 3_000, 2],
        ],
      );
      assert.equal(list[0].projectCrewId, f.jordan.id);
    });

    await t.test("a crew-paid receipt still books its spend", async () => {
      const actual = await as(() => prisma.actualizationEntry.findFirst({ where: { reimbursableExpenseId: f.ice.id } }));
      assert.equal(actual?.actualCents, 4_000);
    });

    await t.test("a crew-paid receipt is never matched to a company card charge", async () => {
      assert.equal(await as(() => finance.autoLinkReceipt(f.ice.id, "user_1")), null);
      await assert.rejects(
        () => as(() => finance.linkReceiptToCharge({ transactionId: "c_40", reimbursableExpenseId: f.ice.id, userId: "user_1" })),
        /out of pocket/,
      );
      const inbox = await as(() => finance.listUncodedSpend());
      const offered = inbox.rows.find((r) => r.transactionId === "c_40")?.receipts.map((r) => r.id) ?? [];
      assert.ok(offered.includes(f.company.id), "the company receipt is offered");
      assert.ok(!offered.includes(f.ice.id), "Jordan's is not");
      assert.equal(await as(() => finance.autoLinkReceipt(f.company.id, "user_1")), "c_40", "the company receipt still links");
    });

    await t.test("paid back settles only this job's out-of-pocket receipts, and can be undone", async () => {
      const changed = await as(() =>
        owed.setRepaid({
          projectId: f.project.id,
          receiptIds: [f.ice.id, f.water.id, f.company.id, f.elsewhere.id],
          paidBack: true,
          note: "Zelle",
          userId: "user_1",
        }),
      );
      assert.equal(changed, 2, "the company receipt and another job's are untouched");
      assert.deepEqual((await as(() => owed.listOwedToCrew(f.project.id))).map((p) => p.name), ["sam   ortiz"]);
      assert.equal((await as(() => prisma.reimbursableExpense.findFirst({ where: { id: f.ice.id } })))?.repaidNote, "Zelle");
      assert.equal((await as(() => prisma.reimbursableExpense.findFirst({ where: { id: f.elsewhere.id } })))?.repaidAt, null);

      assert.equal(await as(() => owed.setRepaid({ projectId: f.project.id, receiptIds: [f.ice.id], paidBack: false, userId: "user_1" })), 1);
      assert.deepEqual((await as(() => owed.listOwedToCrew(f.project.id))).map((p) => [p.name, p.totalCents]), [
        ["Jordan Lee", 4_000],
        ["sam   ortiz", 3_000],
      ]);
    });

    await t.test("a deleted receipt is not owed", async () => {
      await as(() => prisma.reimbursableExpense.update({ where: { id: f.tape.id }, data: { deletedAt: new Date() } }));
      assert.deepEqual(
        (await as(() => owed.listOwedToCrew(f.project.id))).map((p) => [p.name, p.totalCents]),
        [
          ["Jordan Lee", 4_000],
          ["sam   ortiz", 1_800],
        ],
      );
    });
  } finally {
    await db.stop();
  }
});
