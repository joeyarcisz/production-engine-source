import { prisma } from "@/lib/prisma";

export async function deletePortalTask(
  projectId: string,
  taskId: string,
): Promise<boolean> {
  const task = await prisma.portalTask.findFirst({
    where: { id: taskId, projectId },
    select: { id: true },
  });
  if (!task) return false;

  await prisma.portalTask.delete({ where: { id: task.id } });
  return true;
}
