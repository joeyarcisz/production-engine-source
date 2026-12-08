import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";

export async function getInternalBoardId(): Promise<string> {
  const existing = await prisma.taskBoard.findFirst({
    where: { projectId: null },
    select: { id: true },
  });
  if (existing) return existing.id;
  const board = await prisma.taskBoard.create({
    data: { tenantId: requireTenant().tenantId, projectId: null },
    select: { id: true },
  });
  return board.id;
}
