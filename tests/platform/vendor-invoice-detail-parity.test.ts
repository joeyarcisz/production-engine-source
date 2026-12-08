import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { startDatabase } from "./helpers/ephemeral-db";

const read = (path: string) => readFileSync(path, "utf8");

test("vendor invoice detail route exposes the complete donor contract", () => {
  const route = read("app/api/vendor-invoices/[id]/route.ts");
  const helper = read("lib/vendor-invoice-detail.ts");

  assert.match(route, /authorizeRequest\(\{ adminOnly: true \}\)/);
  assert.match(route, /getVendorInvoiceDetail\(id\)/);
  assert.match(route, /updateVendorInvoice\(id,/);
  assert.match(route, /deleteVendorInvoice\(id\)/);
  assert.match(route, /export const GET = withTenantRoute\(GETInner\)/);
  assert.match(route, /export const PATCH = withTenantRoute\(PATCHInner\)/);
  assert.match(route, /export const DELETE = withTenantRoute\(DELETEInner\)/);
  assert.match(
    helper,
    /paymentStatuses: \{ orderBy: \{ updatedAt: "desc" \}, take: 1 \}/,
  );
  assert.match(helper, /project: \{ id: project\.id, title: project\.name \}/);
  assert.match(helper, /amount: amountCents \/ 100/);
  assert.match(helper, /state !== "pending"/);
  assert.match(helper, /reconcileCommitmentLedgerEntry\(/);
});

test("vendor invoice detail preserves tenant and pending-payment boundaries", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip(
      "no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)",
    );
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { deleteVendorInvoice, getVendorInvoiceDetail, updateVendorInvoice } =
      await import("../../lib/vendor-invoice-detail");

    const tenantA = await prismaUnsafe.tenant.create({
      data: {
        slug: "vendor-invoice-detail-a",
        name: "Vendor Invoice Detail A",
      },
    });
    const tenantB = await prismaUnsafe.tenant.create({
      data: {
        slug: "vendor-invoice-detail-b",
        name: "Vendor Invoice Detail B",
      },
    });
    const clientA = await prismaUnsafe.client.create({
      data: { tenantId: tenantA.id, name: "Client A" },
    });
    const clientB = await prismaUnsafe.client.create({
      data: { tenantId: tenantB.id, name: "Client B" },
    });
    const projectA = await prismaUnsafe.project.create({
      data: { tenantId: tenantA.id, clientId: clientA.id, name: "Project A" },
    });
    const projectB = await prismaUnsafe.project.create({
      data: { tenantId: tenantB.id, clientId: clientB.id, name: "Project B" },
    });
    const vendorA = await prismaUnsafe.vendor.create({
      data: { tenantId: tenantA.id, name: "Vendor A", category: "Camera" },
    });
    const vendorB = await prismaUnsafe.vendor.create({
      data: { tenantId: tenantB.id, name: "Vendor B", category: "Grip" },
    });

    const makeInvoice = async (
      tenantId: string,
      projectId: string,
      vendorId: string,
      number: string,
      state: "pending" | "paid",
    ) => {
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
          amountCents: 250_000,
        },
      });
      const invoice = await prismaUnsafe.vendorInvoice.create({
        data: {
          tenantId,
          purchaseOrderId: purchaseOrder.id,
          vendorId,
          invoiceNumber: number,
          invoiceDate: new Date("2026-08-20T00:00:00.000Z"),
          amountCents: 225_550,
        },
      });
      await prismaUnsafe.vendorPaymentStatus.create({
        data: { tenantId, vendorInvoiceId: invoice.id, state },
      });
      return invoice;
    };

    const pending = await makeInvoice(
      tenantA.id,
      projectA.id,
      vendorA.id,
      "INV-A-PENDING",
      "pending",
    );
    const paid = await makeInvoice(
      tenantA.id,
      projectA.id,
      vendorA.id,
      "INV-A-PAID",
      "paid",
    );
    const foreign = await makeInvoice(
      tenantB.id,
      projectB.id,
      vendorB.id,
      "INV-B",
      "pending",
    );

    const asA = <T>(work: () => Promise<T>) =>
      withTenant({ tenantId: tenantA.id }, work);
    const detail = await asA(() => getVendorInvoiceDetail(pending.id));
    assert.equal(detail?.amount, 2255.5);
    assert.equal(detail?.purchaseOrder.project.title, "Project A");
    assert.equal(detail?.paymentStatus?.state, "pending");
    assert.equal("tenantId" in (detail ?? {}), false);
    assert.equal("amountCents" in (detail ?? {}), false);
    assert.equal(await asA(() => getVendorInvoiceDetail(foreign.id)), null);

    const updated = await asA(() =>
      updateVendorInvoice(pending.id, {
        invoiceDate: new Date("2026-08-21T00:00:00.000Z"),
        dueDate: new Date("2026-09-21T00:00:00.000Z"),
        amountCents: 230_001,
        notes: "Approved revision",
      }),
    );
    assert.equal(updated.outcome, "updated");
    if (updated.outcome === "updated") {
      assert.equal(updated.invoice.amount, 2300.01);
      assert.equal("amountCents" in updated.invoice, false);
    }
    const ledger = await prismaUnsafe.commitmentLedgerEntry.findFirstOrThrow({
      where: {
        tenantId: tenantA.id,
        sourceType: "vendor_invoice",
        sourceId: pending.id,
        lifecycleStage: "invoiced",
        voidedAt: null,
      },
    });
    assert.equal(ledger.amountCents, 230_001);
    assert.equal(
      (await asA(() => updateVendorInvoice(paid.id, { notes: "too late" })))
        .outcome,
      "payment_advanced",
    );
    assert.equal(
      (await asA(() => deleteVendorInvoice(paid.id))).outcome,
      "payment_advanced",
    );
    assert.equal(
      (await asA(() => deleteVendorInvoice(foreign.id))).outcome,
      "not_found",
    );
    assert.equal(
      (await asA(() => deleteVendorInvoice(pending.id))).outcome,
      "deleted",
    );
    assert.equal(
      await prismaUnsafe.vendorInvoice.findUnique({
        where: { id: pending.id },
      }),
      null,
    );
  } finally {
    await db.stop();
  }
});
