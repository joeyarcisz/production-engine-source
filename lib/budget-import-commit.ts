import type { RateType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { budgetBaselineIsLocked } from "@/lib/estimate-budget";

/**
 * The write half of a spreadsheet budget import, shared by the Excel / CSV
 * import (app/api/production/projects/[id]/budget/import-excel) and the
 * Google Sheets import (lib/google-sheets-import.ts). Rows arrive already
 * validated against the import-excel commit schema: AICP category A-I, whole
 * dollars, bounded quantity and days. Additive (append) or replace, never
 * touching crew-synced lines, and refused while the accepted baseline is
 * locked.
 */
export interface BudgetImportCommitRow {
  category: "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I";
  description: string;
  /** Whole dollars. */
  rate: number;
  rateType: RateType;
  quantity: number;
  days: number;
}

export async function commitBudgetImportRows(
  projectId: string,
  mode: "append" | "replace",
  rows: readonly BudgetImportCommitRow[],
) {
  // Get or create the budget. tenantId comes from the existing budget, else
  // from the project (both tenant-scoped via the Prisma extension); the
  // extension re-stamps on write as defense in depth.
  let budget = await prisma.projectBudget.findFirst({ where: { projectId } });
  if (!budget) {
    const project = await prisma.project.findFirst({
      where: { id: projectId },
      select: { tenantId: true },
    });
    if (!project) return { status: "project_not_found" as const };
    budget = await prisma.projectBudget.create({
      data: { projectId, tenantId: project.tenantId },
    });
  }
  if (budgetBaselineIsLocked(budget)) return { status: "baseline_locked" as const };
  const budgetId = budget.id;
  const tenantId = budget.tenantId;

  // Build + write inside one transaction so the per-category sortOrder read and
  // the insert are atomic (concurrent imports cannot collide on sortOrder).
  const { fullBudget, created, expected } = await prisma.$transaction(async (tx) => {
    if (mode === "replace") {
      // Preserve crew-synced lines: they are authoritative output of
      // project-crew-sync and are NOT recreated by an import, so wiping them
      // here would silently drop them until each ProjectCrew row is re-saved.
      // Replace clears only the manually-entered / previously-imported lines.
      await tx.budgetLineItem.deleteMany({ where: { budgetId, sourceProjectCrewId: null } });
    }

    // Additive sortOrder per category, read inside the txn for consistency.
    // After a replace the cleared categories seed at 0.
    const sortByCategory: Record<string, number> = {};
    if (mode === "append") {
      const maxes = await tx.budgetLineItem.groupBy({
        by: ["category"],
        where: { budgetId },
        _max: { sortOrder: true },
      });
      for (const m of maxes) sortByCategory[m.category] = (m._max.sortOrder ?? -1) + 1;
    }

    const data = rows.map((r) => {
      const sortOrder = sortByCategory[r.category] ?? 0;
      sortByCategory[r.category] = sortOrder + 1;
      return {
        tenantId,
        budgetId,
        category: r.category,
        description: r.description,
        unitRateCents: Math.round(r.rate * 100),
        rateType: r.rateType,
        quantity: r.quantity,
        days: r.days,
        overtimeRateCents: 0,
        overtimeHours: 0,
        markupBps: 0,
        actualCents: null,
        sortOrder,
      };
    });

    const result = await tx.budgetLineItem.createMany({ data });
    const budgetAfter = await tx.projectBudget.findFirst({
      where: { id: budgetId },
      include: { lineItems: { orderBy: [{ category: "asc" }, { sortOrder: "asc" }] } },
    });
    return { fullBudget: budgetAfter, created: result.count, expected: data.length };
  });

  return { status: "committed" as const, fullBudget, created, expected, budgetId };
}
