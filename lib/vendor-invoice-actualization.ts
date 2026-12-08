import type { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { persistActualizationSummary } from "@/lib/actualization-summary";

type AppTransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];
type ActualizationTx = Pick<
  AppTransactionClient,
  "vendorInvoice" | "actualizationEntry"
>;

export type VendorInvoiceActualizationInput = {
  tenantId: string;
  vendorInvoiceId: string;
};

export type VendorInvoiceActualizationResult =
  | { outcome: "synced"; projectId: string }
  | { outcome: "removed"; projectId: string }
  | { outcome: "skipped" };

/**
 * Mirror a paid, budget-coded vendor invoice into the actualization ledger.
 *
 * ActualizationEntry (tenantId, vendorInvoiceId) is the idempotency key: calling this
 * twice for the same paid, coded invoice upserts the same row rather than
 * creating a second one. Reverting the invoice to a non-paid state, or an
 * invoice with no budgetLineItemId, deletes any entry keyed to it instead.
 * Every query is scoped by tenantId, so an id from another tenant resolves to
 * no invoice and touches no row.
 */
export async function syncVendorInvoiceActualization(
  tx: ActualizationTx,
  { tenantId, vendorInvoiceId }: VendorInvoiceActualizationInput,
): Promise<VendorInvoiceActualizationResult> {
  const invoice = await tx.vendorInvoice.findFirst({
    where: { id: vendorInvoiceId, tenantId },
    select: {
      invoiceNumber: true,
      amountCents: true,
      budgetLineItemId: true,
      purchaseOrder: { select: { projectId: true } },
      budgetLineItem: { select: { category: true } },
      paymentStatuses: {
        select: { state: true },
        orderBy: { updatedAt: "desc" },
        take: 1,
      },
    },
  });

  if (!invoice) {
    await tx.actualizationEntry.deleteMany({
      where: { tenantId, vendorInvoiceId },
    });
    return { outcome: "skipped" };
  }

  const projectId = invoice.purchaseOrder.projectId;
  const isPaid = invoice.paymentStatuses[0]?.state === "paid";

  if (!isPaid || !invoice.budgetLineItemId) {
    await tx.actualizationEntry.deleteMany({
      where: { tenantId, vendorInvoiceId },
    });
    return { outcome: "removed", projectId };
  }

  const estimateCents = 0;
  const actualCents = invoice.amountCents;
  const varianceCents = actualCents - estimateCents;
  const department = invoice.budgetLineItem?.category || "Vendors";
  const label = `Vendor invoice ${invoice.invoiceNumber}`;

  await tx.actualizationEntry.upsert({
    where: { tenantId_vendorInvoiceId: { tenantId, vendorInvoiceId } },
    create: {
      tenantId,
      projectId,
      budgetLineItemId: invoice.budgetLineItemId,
      vendorInvoiceId,
      department,
      label,
      estimateCents,
      actualCents,
      varianceCents,
    },
    update: {
      projectId,
      budgetLineItemId: invoice.budgetLineItemId,
      department,
      label,
      estimateCents,
      actualCents,
      varianceCents,
    },
  });

  return { outcome: "synced", projectId };
}

/**
 * Recompute the cached actualization summary once a sync above has
 * committed. `persistActualizationSummary` reads through the ambient scoped
 * client (lib/actualization-summary.ts), which does not see writes made
 * inside an in-flight `prisma.$transaction`; call this only after that
 * transaction has resolved, the same separation the DPR path
 * (lib/dpr-actualization.ts) keeps between materializing entries and
 * recomputing the summary.
 */
export async function refreshVendorInvoiceActualizationSummary(
  tenantId: string,
  result: VendorInvoiceActualizationResult,
) {
  if (result.outcome === "skipped") return;
  await withTenant({ tenantId }, () =>
    persistActualizationSummary(result.projectId),
  );
}
