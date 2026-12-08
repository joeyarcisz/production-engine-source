import type { VendorCommitmentStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { syncCommitmentSupersession } from "@/lib/purchase-order-supersession";
import { canTransitionCommitment } from "@/lib/vendor-commitment-status";

export async function getVendorCommitmentDetail(id: string) {
  const commitment = await prisma.vendorCommitment.findFirst({
    where: { id },
    include: {
      vendor: { select: { id: true, name: true, category: true } },
      project: { select: { id: true, name: true } },
      vendorQuote: { select: { id: true, quoteNumber: true, notes: true } },
      purchaseOrders: { orderBy: { issuedAt: "desc" } },
    },
  });
  if (!commitment) return null;
  const { project, vendorQuote, ...row } = commitment;
  return {
    ...row,
    project: { id: project.id, title: project.name },
    fromQuote: vendorQuote
      ? {
          id: vendorQuote.id,
          quoteNumber: vendorQuote.quoteNumber,
          description: vendorQuote.notes,
        }
      : null,
  };
}

export type VendorCommitmentUpdate = {
  description?: string;
  startDate?: Date | null;
  endDate?: Date | null;
  rateCents?: number | null;
  notes?: string | null;
};

export async function updateVendorCommitment(
  id: string,
  data: VendorCommitmentUpdate,
) {
  const existing = await prisma.vendorCommitment.findFirst({ where: { id } });
  if (!existing) return { outcome: "not_found" as const };
  if (existing.status === "fulfilled" || existing.status === "cancelled") {
    return { outcome: "terminal" as const, status: existing.status };
  }
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.vendorCommitment.update({ where: { id }, data });
    await syncCommitmentSupersession(
      id,
      "Vendor commitment updated",
      tx,
    );
    return row;
  });
  return { outcome: "updated" as const, commitment: updated };
}

export async function deleteVendorCommitment(id: string) {
  const existing = await prisma.vendorCommitment.findFirst({
    where: { id },
    select: { id: true, _count: { select: { purchaseOrders: true } } },
  });
  if (!existing) return { outcome: "not_found" as const };
  if (existing._count.purchaseOrders > 0) {
    return {
      outcome: "purchase_orders" as const,
      error: "Cancel associated POs before deleting this commitment",
    };
  }
  await prisma.vendorCommitment.delete({ where: { id } });
  return { outcome: "deleted" as const };
}

export async function transitionVendorCommitment(
  id: string,
  status: Extract<VendorCommitmentStatus, "booked" | "active" | "fulfilled">,
) {
  const existing = await prisma.vendorCommitment.findFirst({
    where: { id },
    select: { id: true, status: true },
  });
  if (!existing) return { outcome: "not_found" as const };
  if (!canTransitionCommitment(existing.status, status)) {
    return {
      outcome: "invalid" as const,
      from: existing.status,
      to: status,
    };
  }
  const updated = await prisma.$transaction(async (tx) => {
    const flip = await tx.vendorCommitment.updateMany({
      where: { id, status: existing.status },
      data: { status },
    });
    if (flip.count === 0) return false;
    await syncCommitmentSupersession(
      id,
      `Vendor commitment moved to ${status}`,
      tx,
    );
    return true;
  });
  return updated
    ? { outcome: "updated" as const, status }
    : { outcome: "concurrent" as const };
}
