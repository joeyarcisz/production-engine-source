import { prisma } from "@/lib/prisma";

export async function deleteProjectBudgetByProjectId(
  projectId: string,
): Promise<boolean> {
  const existing = await prisma.projectBudget.findFirst({
    where: { projectId },
    select: { id: true },
  });
  if (!existing) return false;

  await prisma.projectBudget.delete({ where: { id: existing.id } });
  return true;
}
