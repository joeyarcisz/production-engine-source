import { prisma } from "@/lib/prisma";
import { reconcileCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { requireTenant } from "@/lib/tenant-context";
import {
  refreshVendorInvoiceActualizationSummary,
  syncVendorInvoiceActualization,
} from "@/lib/vendor-invoice-actualization";

function toMutationResponse<
  T extends { tenantId: string; amountCents: number },
>(invoice: T) {
  const { tenantId: _tenantId, amountCents, ...row } = invoice;
  void _tenantId;
  return { ...row, amount: amountCents / 100 };
}

export async function getVendorInvoiceDetail(id: string) {
  const invoice = await prisma.vendorInvoice.findFirst({
    where: { id },
    include: {
      vendor: { select: { id: true, name: true, category: true } },
      purchaseOrder: {
        select: {
          id: true,
          number: true,
          projectId: true,
          project: { select: { id: true, name: true } },
        },
      },
      paymentStatuses: { orderBy: { updatedAt: "desc" }, take: 1 },
    },
  });
  if (!invoice) return null;
  const {
    tenantId: _tenantId,
    amountCents,
    purchaseOrder,
    paymentStatuses,
    ...row
  } = invoice;
  void _tenantId;
  const { project, ...purchaseOrderRow } = purchaseOrder;
  return {
    ...row,
    amount: amountCents / 100,
    purchaseOrder: {
      ...purchaseOrderRow,
      project: { id: project.id, title: project.name },
    },
    paymentStatus: paymentStatuses[0] ?? null,
  };
}

export type VendorInvoiceUpdate = {
  invoiceDate?: Date;
  dueDate?: Date | null;
  amountCents?: number;
  notes?: string | null;
  documentId?: string | null;
  budgetLineItemId?: string | null;
};

// Everything but the budget line is locked once payment moves past pending,
// because what was paid is a record. Coding a paid invoice to a budget line
// is allowed: that is how it reaches actuals after the fact.
const RESTRICTED_TO_PENDING = [
  "invoiceDate",
  "dueDate",
  "amountCents",
  "notes",
  "documentId",
] as const;

export async function updateVendorInvoice(
  id: string,
  data: VendorInvoiceUpdate,
) {
  const { tenantId } = requireTenant();
  const existing = await prisma.vendorInvoice.findFirst({
    where: { id },
    include: {
      paymentStatuses: { orderBy: { updatedAt: "desc" }, take: 1 },
      purchaseOrder: { select: { projectId: true } },
    },
  });
  if (!existing) return { outcome: "not_found" as const };
  const isPending = existing.paymentStatuses[0]?.state === "pending";
  const touchesRestricted = RESTRICTED_TO_PENDING.some(
    (key) => data[key] !== undefined,
  );
  if (!isPending && touchesRestricted) {
    return { outcome: "payment_advanced" as const };
  }
  if (data.budgetLineItemId) {
    const line = await prisma.budgetLineItem.findFirst({
      where: { id: data.budgetLineItemId, tenantId },
      select: { budget: { select: { projectId: true } } },
    });
    if (!line || line.budget.projectId !== existing.purchaseOrder.projectId) {
      return { outcome: "invalid_budget_line" as const };
    }
  }
  const { updated, actualization } = await prisma.$transaction(async (tx) => {
    const row = await tx.vendorInvoice.update({ where: { id }, data });
    await reconcileCommitmentLedgerEntry(
      {
        projectId: existing.purchaseOrder.projectId,
        sourceType: "vendor_invoice",
        sourceId: row.id,
        lifecycleStage: "invoiced",
        label: `Vendor invoice ${row.invoiceNumber}`,
        amountCents: row.amountCents,
        currency: row.currency,
        dueDate: row.dueDate,
      },
      "Vendor invoice updated",
      tx,
    );
    const actualization = await syncVendorInvoiceActualization(tx, {
      tenantId,
      vendorInvoiceId: row.id,
    });
    return { updated: row, actualization };
  });
  // Reads through the ambient scoped client, so it must run after the
  // transaction above has committed, not inside it.
  await refreshVendorInvoiceActualizationSummary(tenantId, actualization);
  return {
    outcome: "updated" as const,
    invoice: toMutationResponse(updated),
    projectId: existing.purchaseOrder.projectId,
  };
}

export async function deleteVendorInvoice(id: string) {
  const existing = await prisma.vendorInvoice.findFirst({
    where: { id },
    include: {
      paymentStatuses: { orderBy: { updatedAt: "desc" }, take: 1 },
    },
  });
  if (!existing) return { outcome: "not_found" as const };
  if (existing.paymentStatuses[0]?.state !== "pending") {
    return { outcome: "payment_advanced" as const };
  }
  await prisma.vendorInvoice.delete({ where: { id } });
  return { outcome: "deleted" as const };
}
