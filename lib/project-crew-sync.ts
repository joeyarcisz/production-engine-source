import { prisma } from "./prisma";
import { ensureProjectSourcingBudget } from "./project-sourcing-budget-sync";

export async function syncProjectCrewToBudgetLine(projectCrewId: string) {
  const crew = await prisma.projectCrew.findFirst({
    where: { id: projectCrewId },
    select: {
      id: true,
      tenantId: true,
      projectId: true,
      role: true,
      name: true,
      dayRateCents: true,
      kitFeeCents: true,
      project: { select: { scheduleDays: { select: { id: true } } } },
    },
  });
  if (!crew) return null;
  if (!crew.dayRateCents || crew.dayRateCents <= 0) {
    await prisma.budgetLineItem.deleteMany({
      where: { sourceProjectCrewId: crew.id },
    });
    return null;
  }
  const budget = await ensureProjectSourcingBudget(crew.projectId);
  if (!budget) return null;
  const data = {
    budgetId: budget.id,
    category: "B",
    description: `${crew.role}: ${crew.name}`,
    unitRateCents: crew.dayRateCents + (crew.kitFeeCents ?? 0),
    rateType: "DAY" as const,
    quantity: 1,
    days: Math.max(crew.project.scheduleDays.length, 1),
    notes: crew.kitFeeCents ? "Kit fee included in the unit rate." : null,
  };
  const existing = await prisma.budgetLineItem.findFirst({
    where: { sourceProjectCrewId: crew.id },
  });
  if (existing)
    return prisma.budgetLineItem.update({ where: { id: existing.id }, data });
  return prisma.budgetLineItem.create({
    data: { tenantId: crew.tenantId, ...data, sourceProjectCrewId: crew.id },
  });
}

export async function removeBudgetLineForProjectCrew(projectCrewId: string) {
  return prisma.budgetLineItem.deleteMany({
    where: { sourceProjectCrewId: projectCrewId },
  });
}
