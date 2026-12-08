import { prisma } from "@/lib/prisma";
import { syncDeliverableStatus } from "@/lib/deliverable-rollup";

async function authUsersById(ids: readonly (string | null)[]) {
  const uniqueIds = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (uniqueIds.length === 0) {
    return new Map<string, { id: string; name: string | null }>();
  }
  const users = await prisma.authUser.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, name: true },
  });
  return new Map(users.map((user) => [user.id, user]));
}

export async function getTrafficVersion(id: string) {
  const version = await prisma.versionVariant.findFirst({
    where: { id },
    include: {
      deliverable: { select: { id: true, title: true } },
      project: { select: { id: true, name: true } },
      parentVersion: {
        select: { id: true, label: true, versionTag: true, status: true },
      },
      childVersions: {
        select: { id: true, label: true, versionTag: true, status: true },
      },
      qcPasses: { orderBy: { createdAt: "desc" } },
      legalCopies: { orderBy: { createdAt: "desc" } },
      trafficPackages: {
        include: { _count: { select: { deliveryReceipts: true } } },
        orderBy: { createdAt: "desc" },
      },
      localizations: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!version) return null;

  const users = await authUsersById(
    version.legalCopies.map((copy) => copy.approvedByUserId),
  );
  return {
    ...version,
    project: { id: version.project.id, title: version.project.name },
    legalCopies: version.legalCopies.map((copy) => ({
      ...copy,
      approvedByUser: copy.approvedByUserId
        ? (users.get(copy.approvedByUserId) ?? null)
        : null,
    })),
  };
}

export async function deleteTrafficVersion(id: string) {
  const existing = await prisma.versionVariant.findFirst({
    where: { id },
    select: { id: true, projectId: true, label: true, deliverableId: true },
  });
  if (!existing) return null;

  await prisma.versionVariant.delete({ where: { id } });
  await syncDeliverableStatus(
    existing.deliverableId,
    "DELETE /api/traffic/versions/[id]",
  );
  return existing;
}
