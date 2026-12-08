import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { canTransitionPurchaseOrder } from "@/lib/vendor-commitment-status";
import { voidCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { syncCommitmentSupersession } from "@/lib/purchase-order-supersession";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;

  // The id comes from the URL path, not a body FK: H5 does not model route
  // params as tainted. This findFirst is still auto-scoped to the caller's
  // tenant by the Prisma extension, so a foreign-tenant id 404s rather than
  // leaking whether the row exists.
  const po = await prisma.purchaseOrder.findFirst({ where: { id } });
  if (!po) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!canTransitionPurchaseOrder(po.status, "cancelled")) {
    return NextResponse.json(
      { error: `Cannot cancel from ${po.status}` },
      { status: 409 },
    );
  }

  // Atomic: flip the status, void the PO's own committed ledger row, and hand
  // the committed figure back to whatever still owns it. Voiding
  // (voidedAt/voidReason), not a negative reversal row, matches
  // lib/commitment-ledger.ts's convention and keeps the audit trail.
  //
  // The sync call is the inverse of the void that PO issuance performed. The
  // status update runs FIRST so the sync's live-PO lookup already sees this PO
  // as cancelled: with no other live PO the still-booked commitment gets its
  // own row back, and without that the vendor stays committed while the
  // project's committed cost silently drops to zero.
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.purchaseOrder.update({
      where: { id },
      data: { status: "cancelled" },
    });
    await voidCommitmentLedgerEntry(
      "purchase_order",
      id,
      `Cancelled ${po.number}`,
      tx,
    );
    await syncCommitmentSupersession(
      po.commitmentId,
      `Restored after ${po.number} was cancelled`,
      tx,
    );
    return result;
  });

  try {
    await logActivity({
      type: "updated",
      description: `Cancelled PO ${po.number}`,
      projectId: po.projectId,
      metadata: { action: "cancel_purchase_order", purchaseOrderId: po.id },
    });
  } catch (activityError) {
    logError(
      { route: "POST /api/purchase-orders/[id]/cancel (activity)" },
      activityError,
    );
  }

  return NextResponse.json(updated);
}

export const POST = withTenantRoute(POST_inner);
