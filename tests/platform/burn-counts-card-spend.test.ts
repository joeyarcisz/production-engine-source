/**
 * EFC and the burn report count card and petty-cash spend (lib/off-ledger-spend.ts).
 *
 * Both read the commitment ledger, where a paid crew bill or vendor invoice
 * lands. A receipt snapped on set, a card charge coded from the bank and a
 * hot cost bought on the day book only an ActualizationEntry, so the burn
 * left them out. This pins that each lands in spend once: a purchase hot cost
 * leaves committed when it is spent (as itself or as the receipt that settled
 * it), a labor hot cost stays committed until its crew bill is paid, and an
 * actual with no known source is not guessed at.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

test("EFC and the burn report count receipts, card charges and purchase hot costs once", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { computeEFC } = await import("../../lib/efc");
    const { computeBurnReport } = await import("../../lib/burn-rate");
    const { reconcileHotCostActuals } = await import("../../lib/hot-cost-settlement");
    const { syncReceiptActualization } = await import("../../lib/receipt-actualization");
    const finance = await import("../../lib/plaid-finance-db");

    const tenant = await prisma.tenant.create({ data: { slug: "burn-card-spend", name: "Burn Card Spend" } });
    const tenantId = tenant.id;
    const as = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId, writable: true, userId: "user_1" }, fn);
    const daysAgo = (n: number) => {
      const d = new Date(Date.now() - n * 86_400_000);
      return new Date(`${d.toISOString().slice(0, 10)}T00:00:00Z`);
    };

    const { project, grip } = await as(async () => {
      const client = await prisma.client.create({ data: { tenantId, name: "Northstar" } });
      const project = await prisma.project.create({ data: { tenantId, clientId: client.id, name: "Spot" } });
      const budget = await prisma.projectBudget.create({ data: { tenantId, projectId: project.id } });
      const grip = await prisma.budgetLineItem.create({
        data: { tenantId, budgetId: budget.id, category: "E", description: "Grip expendables", sortOrder: 1 },
      });
      const dpr = await prisma.dailyProductionReport.create({ data: { tenantId, projectId: project.id, shootDate: daysAgo(2) } });
      const hotCost = async (category: "extra_gear" | "overtime", label: string, amountCents: number) => {
        const row = await prisma.hotCostEntry.create({
          data: { tenantId, projectId: project.id, dprId: dpr.id, category, label, amountCents, approved: true, occurredAt: daysAgo(2) },
        });
        // What the hot-cost routes write: a committed ledger row nothing ever voids.
        await prisma.commitmentLedgerEntry.create({
          data: { tenantId, projectId: project.id, sourceType: "hot_cost", sourceId: row.id, hotCostEntryId: row.id, lifecycleStage: "committed", label, amountCents },
        });
        return row;
      };
      await hotCost("extra_gear", "Extra C-stands", 25_000);
      await hotCost("extra_gear", "Sandbags", 7_500);
      await hotCost("overtime", "Grip overtime", 18_000);
      await prisma.dailyProductionReport.update({ where: { id: dpr.id }, data: { status: "wrapped" } });

      // A crew bill already paid through the ledger.
      await prisma.commitmentLedgerEntry.create({
        data: { tenantId, projectId: project.id, sourceType: "crew_invoice", sourceId: "ci_paid", lifecycleStage: "paid", department: "A", label: "Gaffer", amountCents: 50_000 },
      });
      // An actual with no known source: left out, as before.
      await prisma.actualizationEntry.create({
        data: { tenantId, projectId: project.id, department: "E", label: "Typed by hand", estimateCents: 0, actualCents: 99_900, varianceCents: 99_900 },
      });

      const receipt = await prisma.reimbursableExpense.create({
        data: { tenantId, projectId: project.id, description: "C-stands", vendorName: "Filmtools", amountCents: 25_000, incurredAt: daysAgo(2), budgetLineItemId: grip.id },
      });
      await syncReceiptActualization(prisma, { tenantId, reimbursableExpenseId: receipt.id });

      await prisma.plaidItem.create({
        data: { tenantId, itemId: "item_b", institutionName: "First Bank", accessTokenEncrypted: new Uint8Array([1]) },
      });
      await prisma.plaidAccount.create({
        data: { tenantId, itemId: "item_b", accountId: "acc_b", name: "Card", type: "depository", availableBalance: "5000.00" },
      });
      await prisma.plaidTransaction.create({
        data: { tenantId, accountId: "acc_b", transactionId: "t_tape", date: daysAgo(10), name: "Tape", amount: "40.00" },
      });
      return { project, grip };
    });

    await as(() => reconcileHotCostActuals(project.id));
    await as(() => finance.codeSpend({ transactionIds: ["t_tape"], projectId: project.id, budgetLineItemId: grip.id, userId: "user_1" }));

    // Crew bill 500 + receipt 250 (it settled the C-stands hot cost) + card 40 + sandbags 75.
    const spent = 50_000 + 25_000 + 4_000 + 7_500;
    // Only the overtime is still owed.
    const owed = 18_000;

    const efc = await as(() => computeEFC(project.id));
    assert.equal(Math.round(efc.actual * 100), spent);
    assert.equal(Math.round(efc.committed * 100), owed);

    const burn = await as(() => computeBurnReport(project.id));
    assert.equal(Math.round(burn.spendToDate * 100), spent);
    assert.equal(Math.round(burn.committedToDate * 100), owed);
    assert.equal(Math.round((burn.byDepartment.find((d) => d.code === "E")?.actual ?? 0) * 100), 25_000 + 4_000, "the receipt and the card charge, on their budget line's category");
  } finally {
    await db.stop();
  }
});
