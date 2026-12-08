import type { VendorQuoteStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { syncCommitmentSupersession } from "@/lib/purchase-order-supersession";
import { canTransitionQuote } from "@/lib/vendor-commitment-status";

class AlreadyConvertedError extends Error {}

export async function transitionVendorQuote(
  id: string,
  status: Extract<VendorQuoteStatus, "open" | "accepted" | "rejected">,
) {
  const quote = await prisma.vendorQuote.findFirst({
    where: { id },
    select: { id: true, status: true, projectId: true, notes: true },
  });
  if (!quote) return { outcome: "not_found" as const };
  if (!canTransitionQuote(quote.status, status)) {
    return { outcome: "invalid" as const, from: quote.status, to: status };
  }
  const flip = await prisma.vendorQuote.updateMany({
    where: { id, status: quote.status },
    data: { status },
  });
  if (flip.count === 0) return { outcome: "concurrent" as const };
  return {
    outcome: "updated" as const,
    quote: await prisma.vendorQuote.findFirst({ where: { id } }),
    projectId: quote.projectId,
  };
}

export async function convertVendorQuote(id: string) {
  const quote = await prisma.vendorQuote.findFirst({
    where: { id },
    select: {
      id: true,
      tenantId: true,
      vendorId: true,
      projectId: true,
      quoteNumber: true,
      status: true,
      totalCents: true,
      currency: true,
      notes: true,
    },
  });
  if (!quote) return { outcome: "not_found" as const };
  if (!quote.projectId) return { outcome: "project_required" as const };
  if (!canTransitionQuote(quote.status, "converted")) {
    return { outcome: "invalid" as const, from: quote.status };
  }
  try {
    const commitment = await prisma.$transaction(async (tx) => {
      const row = await tx.vendorCommitment.create({
        data: {
          tenantId: quote.tenantId,
          vendorId: quote.vendorId,
          projectId: quote.projectId!,
          vendorQuoteId: quote.id,
          description: quote.quoteNumber
            ? `Vendor quote ${quote.quoteNumber}`
            : "Vendor quote",
          rateCents: quote.totalCents,
          currency: quote.currency,
          notes: quote.notes,
        },
      });
      const flip = await tx.vendorQuote.updateMany({
        where: { id, status: quote.status },
        data: { status: "converted" },
      });
      if (flip.count === 0) throw new AlreadyConvertedError();
      await syncCommitmentSupersession(
        row.id,
        "Vendor quote converted to commitment",
        tx,
      );
      return row;
    });
    return {
      outcome: "converted" as const,
      commitment,
      projectId: quote.projectId,
    };
  } catch (error) {
    if (error instanceof AlreadyConvertedError) {
      return { outcome: "concurrent" as const };
    }
    throw error;
  }
}
