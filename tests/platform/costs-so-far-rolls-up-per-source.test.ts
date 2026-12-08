/**
 * Costs So Far adds sources and takes the stage max within one.
 *
 * Walked 2026-09-06 on a $24,000 job: a $450 hot cost (only ever
 * `committed`) plus a $2,600 gaffer recorded paid (only ever `paid`) read
 * "Costs so far $2,600" and "Current margin $23,550" on the same page. The
 * project-wide stage max hid the hot cost, and margin subtracted committed
 * alone, so the paid crew never reduced it. Both trees documented this as
 * the known limit of the stage max; the fix is the per-source rollup that
 * note asked for.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { rollUpCostsSoFarCents } from "../../lib/project-financials";
import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("a hot cost and a paid crew row are different money and add up", () => {
  assert.equal(
    rollUpCostsSoFarCents([
      { sourceType: "hot_cost", sourceId: "h1", lifecycleStage: "committed", amountCents: 45000 },
      { sourceType: "project_crew", sourceId: "c1", lifecycleStage: "paid", amountCents: 260000 },
    ]),
    305000,
    "this read $2,600 before",
  );
});

test("a purchase order and the invoice billed against it still count once", () => {
  assert.equal(
    rollUpCostsSoFarCents([
      { sourceType: "purchase_order", sourceId: "po1", lifecycleStage: "committed", amountCents: 100000 },
      { sourceType: "purchase_order", sourceId: "po1", lifecycleStage: "invoiced", amountCents: 60000 },
    ]),
    100000,
  );
  // Paying the invoice is not a refund and not a second cost.
  assert.equal(
    rollUpCostsSoFarCents([
      { sourceType: "purchase_order", sourceId: "po1", lifecycleStage: "committed", amountCents: 100000 },
      { sourceType: "purchase_order", sourceId: "po1", lifecycleStage: "paid", amountCents: 60000 },
      { sourceType: "purchase_order", sourceId: "po1", lifecycleStage: "invoiced", amountCents: 40000 },
    ]),
    100000,
  );
});

test("a vendor invoice grouped under its purchase order is the same money as the PO", () => {
  // Walked 2026-09-06: PO-00001 issued for $3,400, HCGE-2041 received and
  // paid for $3,400. The invoice is written under its own id, so without
  // the group key the pair read $6,800.
  assert.equal(
    rollUpCostsSoFarCents([
      { sourceType: "purchase_order", sourceId: "po1", lifecycleStage: "committed", amountCents: 340000 },
      { sourceType: "vendor_invoice", sourceId: "inv1", lifecycleStage: "paid", amountCents: 340000, groupKey: "purchase_order:po1" },
    ]),
    340000,
  );
  // A partial invoice stays capped by the PO it bills against.
  assert.equal(
    rollUpCostsSoFarCents([
      { sourceType: "purchase_order", sourceId: "po1", lifecycleStage: "committed", amountCents: 340000 },
      { sourceType: "vendor_invoice", sourceId: "inv1", lifecycleStage: "invoiced", amountCents: 120000, groupKey: "purchase_order:po1" },
    ]),
    340000,
  );
  // An invoice that overruns the PO is real cost above it.
  assert.equal(
    rollUpCostsSoFarCents([
      { sourceType: "purchase_order", sourceId: "po1", lifecycleStage: "committed", amountCents: 340000 },
      { sourceType: "vendor_invoice", sourceId: "inv1", lifecycleStage: "paid", amountCents: 365000, groupKey: "purchase_order:po1" },
    ]),
    365000,
  );
});

test("two crew paid with nothing committed behind them both show", () => {
  assert.equal(
    rollUpCostsSoFarCents([
      { sourceType: "project_crew", sourceId: "c1", lifecycleStage: "paid", amountCents: 175000 },
      { sourceType: "project_crew", sourceId: "c2", lifecycleStage: "paid", amountCents: 95000 },
      { sourceType: "project_crew", sourceId: "c2", lifecycleStage: "expected", amountCents: 95000 },
    ]),
    270000,
    "expected rows are forecasts, not cost",
  );
  assert.equal(rollUpCostsSoFarCents([]), 0);
});

test("the live summary rolls up per source and margin subtracts costs so far", () => {
  const src = read("lib/project-financials.ts");
  assert.match(src, /by: \["sourceType", "sourceId", "lifecycleStage"\]/, "the ledger must be grouped per source");
  assert.match(src, /const costsSoFarCents = rollUpCostsSoFarCents\(commitmentRows\);/);
  assert.match(src, /groupKey: `purchase_order:\$\{purchaseOrderId\}`/, "vendor invoices roll up under their PO");
  assert.match(src, /const currentMarginCents = approvedRevenueCents - costsSoFarCents;/, "paid crew must reduce margin");
  assert.doesNotMatch(src, /const currentMarginCents = approvedRevenueCents - committedCostCents;/);
  assert.match(read("components/admin/ProjectMoneyCard.tsx"), /meaning="Project value minus costs so far"/, "the tile says what it subtracts");
});

test("a booked vendor, its PO and its paid invoice count once in the live summary", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) throw new Error("the vendor chain proof could not start a database; do not skip it in CI.");
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;
  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { getProjectFinancials } = await import("../../lib/project-financials");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "vendor-chain", name: "Vendor Chain" } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Bluebonnet Outfitters" } });
    const project = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, name: "Fall campaign", status: "ACTIVE", clientId: client.id },
    });
    await prismaUnsafe.projectBudget.create({
      data: { tenantId: tenant.id, projectId: project.id, contractedBaseCents: 2_400_000 },
    });
    const vendor = await prismaUnsafe.vendor.create({ data: { tenantId: tenant.id, name: "Hill Country G&E" } });
    const commitment = await prismaUnsafe.vendorCommitment.create({
      data: { tenantId: tenant.id, vendorId: vendor.id, projectId: project.id, description: "2-ton G&E package", rateCents: 340000 },
    });
    const po = await prismaUnsafe.purchaseOrder.create({
      data: { tenantId: tenant.id, commitmentId: commitment.id, projectId: project.id, number: "PO-00001", amountCents: 340000 },
    });
    const invoice = await prismaUnsafe.vendorInvoice.create({
      data: {
        tenantId: tenant.id,
        purchaseOrderId: po.id,
        vendorId: vendor.id,
        invoiceNumber: "HCGE-2041",
        invoiceDate: new Date("2026-09-06"),
        amountCents: 340000,
      },
    });
    // The ledger the routes leave behind after book -> PO -> invoice -> paid:
    // the booking row voided by the PO, the PO committed, the invoice paid,
    // plus a hot cost and a paid gaffer that are different money.
    const entries = [
      { sourceType: "vendor_commitment", sourceId: commitment.id, lifecycleStage: "committed", amountCents: 340000, voidedAt: new Date() },
      { sourceType: "purchase_order", sourceId: po.id, lifecycleStage: "committed", amountCents: 340000 },
      { sourceType: "vendor_invoice", sourceId: invoice.id, lifecycleStage: "paid", amountCents: 340000 },
      { sourceType: "hot_cost", sourceId: "hot1", lifecycleStage: "committed", amountCents: 45000 },
      { sourceType: "project_crew", sourceId: "crew1", lifecycleStage: "paid", amountCents: 260000 },
    ] as const;
    for (const entry of entries) {
      await prismaUnsafe.commitmentLedgerEntry.create({
        data: { tenantId: tenant.id, projectId: project.id, label: entry.sourceType, ...entry },
      });
    }

    const fin = await asTenant(() => getProjectFinancials(project.id));
    assert.equal(fin.committedCostCents, 385000);
    assert.equal(fin.paidCostCents, 600000);
    assert.equal(fin.costsSoFarCents, 645000, "this read $9,850 before: the paid invoice was added on top of its PO");
    assert.equal(fin.currentMarginCents, 2_400_000 - 645000);
  } finally {
    await db.stop();
  }
});
