import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

export async function getLatestCashPosition() {
  return prisma.cashPosition.findFirst({
    orderBy: { recordedAt: "desc" },
    select: {
      id: true,
      balanceCents: true,
      source: true,
      recordedAt: true,
      notes: true,
    },
  });
}

export async function recordCashPosition(
  body: { balanceCents: number; notes?: string | null },
) {
  const { tenantId } = requireTenant();
  return prisma.cashPosition.create({
    data: {
      tenantId,
      balanceCents: body.balanceCents,
      source: "manual",
      notes: body.notes?.trim() || null,
    },
  });
}
