import assert from "node:assert/strict";
import test, { after, before } from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

// One database for the whole file. lib/prisma caches its client on first
// import, so a second startDatabase() here would leave that client pointed at
// a stopped server.
// The unsafe test client and the app's tenant-extended client have different
// transaction types; the function only touches two delegates both expose.
type SyncTx = Parameters<
  typeof import("../../lib/vendor-invoice-actualization").syncVendorInvoiceActualization
>[0];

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

test("vendor invoice actualization: sync is idempotent, tenant-scoped, and reverses on unpaid/uncoded", async (t) => {
  if (!db) {
    t.skip(
      "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
    );
    return;
  }

  {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { syncVendorInvoiceActualization } = await import(
      "../../lib/vendor-invoice-actualization"
    );

    const tenantA = await prismaUnsafe.tenant.create({
      data: { slug: "vendor-invoice-actualization-a", name: "Tenant A" },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: { slug: "vendor-invoice-actualization-b", name: "Tenant B" },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: { tenantId: tenantA.id, clientId: clientA.id, name: "Project A" },
    });
    const budgetA = await prismaUnsafe.projectBudget.create({
      data: { tenantId: tenantA.id, projectId: projectA.id },
    });
    const lineA = await prismaUnsafe.budgetLineItem.create({
      data: {
        tenantId: tenantA.id,
        budgetId: budgetA.id,
        category: "Grip",
        description: "Grip package",
      },
    });
    const vendorA = await prismaUnsafe.vendor.create({
      data: { tenantId: tenantA.id, name: "Vendor A", category: "Grip" },
    });

    const makeInvoice = async ({
      tenantId,
      projectId,
      vendorId,
      number,
      budgetLineItemId,
      state,
    }: {
      tenantId: string;
      projectId: string;
      vendorId: string;
      number: string;
      budgetLineItemId?: string;
      state: "pending" | "paid";
    }) => {
      const commitment = await prismaUnsafe.vendorCommitment.create({
        data: {
          tenantId,
          projectId,
          vendorId,
          description: `${number} commitment`,
          status: "active",
        },
      });
      const purchaseOrder = await prismaUnsafe.purchaseOrder.create({
        data: {
          tenantId,
          projectId,
          commitmentId: commitment.id,
          number: `${number}-PO`,
          amountCents: 500_000,
        },
      });
      const invoice = await prismaUnsafe.vendorInvoice.create({
        data: {
          tenantId,
          purchaseOrderId: purchaseOrder.id,
          vendorId,
          invoiceNumber: number,
          invoiceDate: new Date("2026-09-01T00:00:00.000Z"),
          amountCents: 412_345,
          budgetLineItemId: budgetLineItemId ?? null,
        },
      });
      await prismaUnsafe.vendorPaymentStatus.create({
        data: { tenantId, vendorInvoiceId: invoice.id, state },
      });
      return invoice;
    };

    // 1. Paid + coded invoice creates exactly one entry.
    const paidCoded = await makeInvoice({
      tenantId: tenantA.id,
      projectId: projectA.id,
      vendorId: vendorA.id,
      number: "INV-PAID-CODED",
      budgetLineItemId: lineA.id,
      state: "paid",
    });

    await prismaUnsafe.$transaction((tx) =>
      syncVendorInvoiceActualization(tx as unknown as SyncTx, {
        tenantId: tenantA.id,
        vendorInvoiceId: paidCoded.id,
      }),
    );

    let entries = await prismaUnsafe.actualizationEntry.findMany({
      where: { vendorInvoiceId: paidCoded.id },
    });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].tenantId, tenantA.id);
    assert.equal(entries[0].projectId, projectA.id);
    assert.equal(entries[0].budgetLineItemId, lineA.id);
    assert.equal(entries[0].department, "Grip");
    assert.equal(entries[0].label, "Vendor invoice INV-PAID-CODED");
    assert.equal(entries[0].estimateCents, 0);
    assert.equal(entries[0].actualCents, 412_345);
    assert.equal(entries[0].varianceCents, 412_345);

    // 2. Calling twice still leaves exactly one entry (idempotent upsert on
    // the unique vendorInvoiceId key).
    await prismaUnsafe.$transaction((tx) =>
      syncVendorInvoiceActualization(tx as unknown as SyncTx, {
        tenantId: tenantA.id,
        vendorInvoiceId: paidCoded.id,
      }),
    );
    entries = await prismaUnsafe.actualizationEntry.findMany({
      where: { vendorInvoiceId: paidCoded.id },
    });
    assert.equal(entries.length, 1);

    // 3. Reverting to pending removes the entry.
    await prismaUnsafe.vendorPaymentStatus.updateMany({
      where: { tenantId: tenantA.id, vendorInvoiceId: paidCoded.id },
      data: { state: "pending" },
    });
    await prismaUnsafe.$transaction((tx) =>
      syncVendorInvoiceActualization(tx as unknown as SyncTx, {
        tenantId: tenantA.id,
        vendorInvoiceId: paidCoded.id,
      }),
    );
    entries = await prismaUnsafe.actualizationEntry.findMany({
      where: { vendorInvoiceId: paidCoded.id },
    });
    assert.equal(entries.length, 0);

    // 4. Paid but uncoded (no budgetLineItemId) creates no entry.
    const paidUncoded = await makeInvoice({
      tenantId: tenantA.id,
      projectId: projectA.id,
      vendorId: vendorA.id,
      number: "INV-PAID-UNCODED",
      state: "paid",
    });
    await prismaUnsafe.$transaction((tx) =>
      syncVendorInvoiceActualization(tx as unknown as SyncTx, {
        tenantId: tenantA.id,
        vendorInvoiceId: paidUncoded.id,
      }),
    );
    entries = await prismaUnsafe.actualizationEntry.findMany({
      where: { vendorInvoiceId: paidUncoded.id },
    });
    assert.equal(entries.length, 0);

    // 5. Another tenant's invoice id, called under tenant A, is not touched:
    // no entry is created for it and tenant B's own data is unaffected.
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Client B" },
    });
    const projectB = await prismaUnsafe.project.create({
      data: { tenantId: tenantB.id, clientId: clientB.id, name: "Project B" },
    });
    const budgetB = await prismaUnsafe.projectBudget.create({
      data: { tenantId: tenantB.id, projectId: projectB.id },
    });
    const lineB = await prismaUnsafe.budgetLineItem.create({
      data: {
        tenantId: tenantB.id,
        budgetId: budgetB.id,
        category: "Camera",
        description: "Camera package",
      },
    });
    const vendorB = await prismaUnsafe.vendor.create({
      data: { tenantId: tenantB.id, name: "Vendor B", category: "Camera" },
    });
    const foreignPaidCoded = await makeInvoice({
      tenantId: tenantB.id,
      projectId: projectB.id,
      vendorId: vendorB.id,
      number: "INV-B-PAID-CODED",
      budgetLineItemId: lineB.id,
      state: "paid",
    });

    const result = await prismaUnsafe.$transaction((tx) =>
      syncVendorInvoiceActualization(tx as unknown as SyncTx, {
        tenantId: tenantA.id,
        vendorInvoiceId: foreignPaidCoded.id,
      }),
    );
    assert.equal(result.outcome, "skipped");
    entries = await prismaUnsafe.actualizationEntry.findMany({
      where: { vendorInvoiceId: foreignPaidCoded.id },
    });
    assert.equal(entries.length, 0);

    // Tenant B, acting on its own invoice, still gets its own entry.
    await prismaUnsafe.$transaction((tx) =>
      syncVendorInvoiceActualization(tx as unknown as SyncTx, {
        tenantId: tenantB.id,
        vendorInvoiceId: foreignPaidCoded.id,
      }),
    );
    entries = await prismaUnsafe.actualizationEntry.findMany({
      where: { vendorInvoiceId: foreignPaidCoded.id },
    });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].tenantId, tenantB.id);
  }
});

test("vendor invoice actualization: budget line project boundary, paid-amount edits, and delete cascade", async (t) => {
  if (!db) {
    t.skip(
      "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
    );
    return;
  }

  {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { updateVendorInvoice } = await import(
      "../../lib/vendor-invoice-detail"
    );

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "vendor-invoice-actualization-c", name: "Tenant C" },
    });
    const client = await prismaUnsafe.client.create({
      data: { tenantId: tenant.id, name: "Client C" },
    });
    const projectOne = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Project One" },
    });
    const projectTwo = await prismaUnsafe.project.create({
      data: { tenantId: tenant.id, clientId: client.id, name: "Project Two" },
    });
    const budgetOne = await prismaUnsafe.projectBudget.create({
      data: { tenantId: tenant.id, projectId: projectOne.id },
    });
    const budgetTwo = await prismaUnsafe.projectBudget.create({
      data: { tenantId: tenant.id, projectId: projectTwo.id },
    });
    const lineOne = await prismaUnsafe.budgetLineItem.create({
      data: {
        tenantId: tenant.id,
        budgetId: budgetOne.id,
        category: "Grip",
        description: "Grip package",
      },
    });
    const lineTwo = await prismaUnsafe.budgetLineItem.create({
      data: {
        tenantId: tenant.id,
        budgetId: budgetTwo.id,
        category: "Camera",
        description: "Camera package",
      },
    });
    const vendor = await prismaUnsafe.vendor.create({
      data: { tenantId: tenant.id, name: "Vendor C", category: "Grip" },
    });
    const commitment = await prismaUnsafe.vendorCommitment.create({
      data: {
        tenantId: tenant.id,
        projectId: projectOne.id,
        vendorId: vendor.id,
        description: "Commitment C",
        status: "active",
      },
    });
    const purchaseOrder = await prismaUnsafe.purchaseOrder.create({
      data: {
        tenantId: tenant.id,
        projectId: projectOne.id,
        commitmentId: commitment.id,
        number: "PO-C",
        amountCents: 1_000_000,
      },
    });
    const invoice = await prismaUnsafe.vendorInvoice.create({
      data: {
        tenantId: tenant.id,
        purchaseOrderId: purchaseOrder.id,
        vendorId: vendor.id,
        invoiceNumber: "INV-C",
        invoiceDate: new Date("2026-09-01T00:00:00.000Z"),
        amountCents: 100_000,
        budgetLineItemId: lineOne.id,
      },
    });
    await prismaUnsafe.vendorPaymentStatus.create({
      data: { tenantId: tenant.id, vendorInvoiceId: invoice.id, state: "paid" },
    });

    const asTenant = <T>(work: () => Promise<T>) =>
      withTenant({ tenantId: tenant.id }, work);

    // A budget line from a different project on the same tenant is rejected.
    const rejected = await asTenant(() =>
      updateVendorInvoice(invoice.id, { budgetLineItemId: lineTwo.id }),
    );
    assert.equal(rejected.outcome, "invalid_budget_line");

    // The amount on a paid invoice stays locked: what was paid is a record.
    const amountEdit = await asTenant(() =>
      updateVendorInvoice(invoice.id, { amountCents: 250_000 }),
    );
    assert.equal(amountEdit.outcome, "payment_advanced");

    // Coding a paid invoice to a line on its own project posts the actual.
    const coded = await asTenant(() =>
      updateVendorInvoice(invoice.id, { budgetLineItemId: lineOne.id }),
    );
    assert.equal(coded.outcome, "updated");
    const entryAfterCoding = await prismaUnsafe.actualizationEntry.findFirst({
      where: { vendorInvoiceId: invoice.id },
    });
    assert.equal(entryAfterCoding?.budgetLineItemId, lineOne.id);
    assert.equal(entryAfterCoding?.actualCents, 100_000);
    assert.equal(entryAfterCoding?.varianceCents, 100_000);

    // Deleting the invoice removes the actual (cascade, no orphan).
    await prismaUnsafe.vendorInvoice.delete({ where: { id: invoice.id } });
    const entryAfterDelete = await prismaUnsafe.actualizationEntry.findFirst({
      where: { vendorInvoiceId: invoice.id },
    });
    assert.equal(entryAfterDelete, null);
  }
});
