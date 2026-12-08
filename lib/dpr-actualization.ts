import { prisma } from "./prisma";
import { logError } from "./logger";
import { reconcileHotCostActuals } from "./hot-cost-settlement";

/**
 * Materialize approved DPR hot costs into the cents-native actualization
 * ledger. A hot cost whose purchase is already on the books as a receipt or
 * a coded bank charge books nothing of its own (lib/hot-cost-settlement.ts).
 */
export async function materializeDprActualizations(
  dprId: string,
): Promise<{ created: number; skipped: boolean }> {
  try {
    const dpr = await prisma.dailyProductionReport.findFirst({
      where: { id: dprId },
      select: { projectId: true, status: true },
    });
    if (!dpr || dpr.status !== "wrapped") return { created: 0, skipped: true };
    const { created } = await reconcileHotCostActuals(dpr.projectId);
    return { created, skipped: false };
  } catch (error) {
    logError({ route: "materializeDprActualizations" }, error);
    return { created: 0, skipped: false };
  }
}
