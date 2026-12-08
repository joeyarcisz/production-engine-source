import type { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { persistActualizationSummary } from "@/lib/actualization-summary";

type AppTransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];
type ActualizationTx = Pick<
  AppTransactionClient,
  "reimbursableExpense" | "actualizationEntry"
>;

export type ReceiptActualizationInput = {
  tenantId: string;
  reimbursableExpenseId: string;
};

export type ReceiptActualizationResult =
  | { outcome: "synced"; projectId: string }
  | { outcome: "removed"; projectId: string }
  | { outcome: "skipped" };

/**
 * Mirror a budget-coded receipt (ReimbursableExpense.budgetLineItemId set)
 * into the actualization ledger, the same shape
 * lib/vendor-invoice-actualization.ts keeps for coded vendor invoices.
 *
 * ActualizationEntry (tenantId, reimbursableExpenseId) is the idempotency
 * key: calling this twice for the same coded, non-deleted receipt upserts
 * the same row rather than creating a second one. Deleting the receipt, or
 * un-coding it (budgetLineItemId cleared, or recoded to a different line),
 * removes the stale entry: recoding is a delete-then-create because the
 * unique key does not include budgetLineItemId, so the upsert below simply
 * targets the new line and the row itself never duplicates. Every query is
 * scoped by tenantId, so an id from another tenant resolves to no row and
 * touches nothing.
 */
export async function syncReceiptActualization(
  tx: ActualizationTx,
  { tenantId, reimbursableExpenseId }: ReceiptActualizationInput,
): Promise<ReceiptActualizationResult> {
  const receipt = await tx.reimbursableExpense.findFirst({
    where: { id: reimbursableExpenseId, tenantId },
    select: {
      projectId: true,
      deletedAt: true,
      vendorName: true,
      amountCents: true,
      budgetLineItemId: true,
      budgetLineItem: { select: { category: true } },
    },
  });

  if (!receipt) {
    await tx.actualizationEntry.deleteMany({
      where: { tenantId, reimbursableExpenseId },
    });
    return { outcome: "skipped" };
  }

  const projectId = receipt.projectId;

  if (receipt.deletedAt || !receipt.budgetLineItemId) {
    await tx.actualizationEntry.deleteMany({
      where: { tenantId, reimbursableExpenseId },
    });
    return { outcome: "removed", projectId };
  }

  const estimateCents = 0;
  const actualCents = receipt.amountCents;
  const varianceCents = actualCents - estimateCents;
  const department = receipt.budgetLineItem?.category || "Receipts";
  const label = `Receipt ${receipt.vendorName || "uncoded vendor"}`;

  await tx.actualizationEntry.upsert({
    where: { tenantId_reimbursableExpenseId: { tenantId, reimbursableExpenseId } },
    create: {
      tenantId,
      projectId,
      budgetLineItemId: receipt.budgetLineItemId,
      reimbursableExpenseId,
      department,
      label,
      estimateCents,
      actualCents,
      varianceCents,
    },
    update: {
      projectId,
      budgetLineItemId: receipt.budgetLineItemId,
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
 * committed. Same separation lib/vendor-invoice-actualization.ts keeps:
 * `persistActualizationSummary` reads through the ambient scoped client and
 * does not see writes made inside an in-flight `prisma.$transaction`, so
 * this must run only after that transaction has resolved.
 */
export async function refreshReceiptActualizationSummary(
  tenantId: string,
  result: ReceiptActualizationResult,
) {
  if (result.outcome === "skipped") return;
  await withTenant({ tenantId }, () =>
    persistActualizationSummary(result.projectId),
  );
}
