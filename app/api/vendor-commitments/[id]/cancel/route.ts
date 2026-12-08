import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { canTransitionCommitment } from "@/lib/vendor-commitment-status";
import { voidCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { livePurchaseOrderForCommitment } from "@/lib/purchase-order-supersession";
async function POSTInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const row = await prisma.vendorCommitment.findFirst({ where: { id } });
  if (!row)
    return NextResponse.json(
      { error: "Commitment not found" },
      { status: 404 },
    );
  if (!canTransitionCommitment(row.status, "cancelled"))
    return NextResponse.json(
      { error: "Commitment cannot be cancelled" },
      { status: 409 },
    );
  // A live PO carries this commitment's committed figure. Cancelling here
  // would void only the commitment's own (already superseded) row and leave
  // the PO's money booked against the project. Refuse and name the next step
  // rather than cascade-voiding the PO: that is a producer decision with a
  // paper trail, and the donor refuses the same way when a commitment with
  // purchase orders is deleted.
  const livePurchaseOrder = await livePurchaseOrderForCommitment(id);
  if (livePurchaseOrder)
    return NextResponse.json(
      { error: `Cancel purchase order ${livePurchaseOrder.number} first` },
      { status: 409 },
    );
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.vendorCommitment.update({
      where: { id },
      data: { status: "cancelled" },
    });
    await voidCommitmentLedgerEntry(
      "vendor_commitment",
      id,
      "Vendor commitment cancelled",
      tx,
    );
    return result;
  });
  return NextResponse.json(updated);
}
export const POST = withTenantRoute(POSTInner);
