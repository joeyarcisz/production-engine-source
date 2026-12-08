import type { QCResult, RoundKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const TRAFFIC_ROUND_KINDS: readonly RoundKind[] = [
  "assembly",
  "client_creative",
  "finish",
  "release",
];

export const TRAFFIC_QC_RESULTS: readonly QCResult[] = [
  "pending",
  "passed",
  "failed",
  "waived",
];

async function authUsersById(ids: readonly (string | null)[]) {
  const uniqueIds = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (uniqueIds.length === 0) return new Map<string, { id: string; name: string | null }>();

  const users = await prisma.authUser.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, name: true },
  });
  return new Map(users.map((user) => [user.id, user]));
}

export async function listAssetIdentifiers(filters: {
  deliverableId?: string;
  kind?: string;
}) {
  return prisma.assetIdentifier.findMany({
    where: {
      ...(filters.deliverableId ? { deliverableId: filters.deliverableId } : {}),
      ...(filters.kind ? { kind: filters.kind } : {}),
      deliverable: { project: { deletedAt: null } },
    },
    include: {
      deliverable: { select: { id: true, title: true, projectId: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

export async function listLegalCopy(filters: { versionVariantId?: string }) {
  const rows = await prisma.legalCopyVariant.findMany({
    where: {
      ...(filters.versionVariantId
        ? { versionVariantId: filters.versionVariantId }
        : {}),
      versionVariant: { project: { deletedAt: null } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const users = await authUsersById(rows.map((row) => row.approvedByUserId));
  return rows.map((row) => ({
    ...row,
    approvedByUser: row.approvedByUserId
      ? (users.get(row.approvedByUserId) ?? null)
      : null,
  }));
}

export async function listLocalizations(filters: { versionVariantId?: string }) {
  return prisma.localizationVariant.findMany({
    where: {
      ...(filters.versionVariantId
        ? { versionVariantId: filters.versionVariantId }
        : {}),
      versionVariant: { project: { deletedAt: null } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

export async function listTrafficPackages(filters: {
  versionVariantId?: string;
  destination?: string;
  projectId?: string;
}) {
  return prisma.trafficPackage.findMany({
    where: {
      ...(filters.versionVariantId
        ? { versionVariantId: filters.versionVariantId }
        : {}),
      ...(filters.destination ? { destination: filters.destination } : {}),
      ...(filters.projectId
        ? { versionVariant: { projectId: filters.projectId } }
        : { versionVariant: { project: { deletedAt: null } } }),
    },
    include: {
      versionVariant: {
        select: { id: true, label: true, projectId: true, status: true },
      },
      _count: { select: { deliveryReceipts: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}

export async function listQCPasses(filters: {
  versionVariantId?: string;
  round?: RoundKind;
  result?: QCResult;
  projectId?: string;
  since?: string;
}) {
  const rows = await prisma.qCPass.findMany({
    where: {
      ...(filters.versionVariantId
        ? { versionVariantId: filters.versionVariantId }
        : {}),
      ...(filters.round ? { round: filters.round } : {}),
      ...(filters.result ? { result: filters.result } : {}),
      ...(filters.projectId
        ? { versionVariant: { projectId: filters.projectId } }
        : { versionVariant: { project: { deletedAt: null } } }),
      ...(filters.since
        ? { createdAt: { gte: new Date(filters.since) } }
        : {}),
    },
    include: {
      versionVariant: {
        select: {
          id: true,
          label: true,
          deliverableId: true,
          projectId: true,
          status: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const users = await authUsersById(rows.map((row) => row.reviewerUserId));
  return rows.map((row) => ({
    ...row,
    reviewerUser: row.reviewerUserId
      ? (users.get(row.reviewerUserId) ?? null)
      : null,
  }));
}

export async function listDeliveryReceipts(filters: {
  trafficPackageId?: string;
  projectId?: string;
  since?: string;
}) {
  const rows = await prisma.deliveryReceipt.findMany({
    where: {
      ...(filters.trafficPackageId
        ? { trafficPackageId: filters.trafficPackageId }
        : {}),
      ...(filters.projectId
        ? { trafficPackage: { versionVariant: { projectId: filters.projectId } } }
        : {
            trafficPackage: {
              versionVariant: { project: { deletedAt: null } },
            },
          }),
      ...(filters.since
        ? { deliveredAt: { gte: new Date(filters.since) } }
        : {}),
    },
    include: {
      trafficPackage: {
        select: {
          id: true,
          destination: true,
          versionVariantId: true,
          versionVariant: {
            select: { id: true, label: true, projectId: true, status: true },
          },
        },
      },
    },
    orderBy: { deliveredAt: "desc" },
    take: 200,
  });
  const users = await authUsersById(rows.map((row) => row.deliveredByUserId));
  return rows.map((row) => ({
    ...row,
    deliveredByUser: row.deliveredByUserId
      ? (users.get(row.deliveredByUserId) ?? null)
      : null,
  }));
}

export async function listRightsWindows(filters: {
  projectId?: string;
  deliverableId?: string;
  expiresBefore?: string;
  active?: boolean;
  now?: Date;
}) {
  const now = filters.now ?? new Date();
  const rows = await prisma.rightsWindow.findMany({
    where: {
      ...(filters.projectId
        ? { projectId: filters.projectId }
        : { project: { deletedAt: null } }),
      ...(filters.deliverableId ? { deliverableId: filters.deliverableId } : {}),
      ...(filters.expiresBefore
        ? { endsAt: { lte: new Date(filters.expiresBefore) } }
        : {}),
      ...(filters.active
        ? { startsAt: { lte: now }, endsAt: { gt: now } }
        : {}),
    },
    include: {
      deliverable: { select: { id: true, title: true } },
      project: { select: { id: true, name: true } },
      expirationEvents: { orderBy: { daysBefore: "asc" } },
    },
    orderBy: { endsAt: "asc" },
    take: 200,
  });
  return rows.map(({ project, ...row }) => ({
    ...row,
    project: { id: project.id, title: project.name },
  }));
}
