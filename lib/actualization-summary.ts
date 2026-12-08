import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

export type ActualizationRollup = {
  estimatedTotalCents: number;
  actualTotalCents: number;
  varianceTotalCents: number;
  varianceBps: number;
  departmentBreakdown: Record<string, { estimateCents: number; actualCents: number; varianceCents: number }>;
  materialVarianceCount: number;
};

export type ActualizationSummaryResult = ActualizationRollup;

export async function computeActualizationSummary(projectId: string): Promise<ActualizationRollup> {
  const entries = await prisma.actualizationEntry.findMany({ where: { projectId } });
  const result: ActualizationRollup = { estimatedTotalCents: 0, actualTotalCents: 0, varianceTotalCents: 0, varianceBps: 0, departmentBreakdown: {}, materialVarianceCount: 0 };
  for (const row of entries) {
    result.estimatedTotalCents += row.estimateCents;
    result.actualTotalCents += row.actualCents;
    const bucket = result.departmentBreakdown[row.department] ?? { estimateCents: 0, actualCents: 0, varianceCents: 0 };
    bucket.estimateCents += row.estimateCents; bucket.actualCents += row.actualCents; bucket.varianceCents += row.varianceCents;
    result.departmentBreakdown[row.department] = bucket;
    if (row.estimateCents && Math.abs(row.varianceCents / row.estimateCents) > 0.1) result.materialVarianceCount += 1;
  }
  result.varianceTotalCents = result.actualTotalCents - result.estimatedTotalCents;
  result.varianceBps = result.estimatedTotalCents ? Math.round((result.varianceTotalCents * 10_000) / result.estimatedTotalCents) : 0;
  return result;
}

export async function persistActualizationSummary(projectId: string) {
  const summary = await computeActualizationSummary(projectId);
  const { tenantId } = requireTenant();
  return prisma.actualizationSummary.upsert({
    where: { tenantId_projectId: { tenantId, projectId } },
    create: { tenantId, projectId, ...summary, departmentBreakdown: summary.departmentBreakdown },
    update: { ...summary, departmentBreakdown: summary.departmentBreakdown, computedAt: new Date() },
  });
}
