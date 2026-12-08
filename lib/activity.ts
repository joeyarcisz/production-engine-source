import { prisma } from "./prisma";
import type { Prisma } from "@prisma/client";
import { requireTenant } from "@/lib/tenant-context";

type ActivityType = Prisma.ActivityCreateInput["type"];

interface LogActivityParams {
  type: ActivityType;
  description: string;
  metadata?: Prisma.InputJsonValue;
  contactId?: string;
  opportunityId?: string;
  crewMemberId?: string;
  castMemberId?: string;
  /**
   * REQUIRED for project-scoped mutations (anything under /api/production/,
   * /api/wrap/, /api/pre-pro/, /api/shoot/, /api/traffic/, /api/finance/,
   * /api/change-orders/, /api/client-invoices/, /api/production/callsheets/,
   * etc.). Powers the project briefing activity feed and the Assistant
   * Producer audit trail.
   */
  projectId?: string;
  /** Explicit tenant override. When omitted, the ambient tenant scope is required. */
  tenantId?: string;
}

function metadataAction(metadata?: Prisma.InputJsonValue) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return undefined;
  }
  const action = (metadata as Record<string, unknown>).action;
  return typeof action === "string" && action.trim()
    ? action.trim()
    : undefined;
}

export async function logActivity({
  type,
  description,
  metadata,
  contactId,
  opportunityId,
  crewMemberId,
  castMemberId,
  projectId,
  tenantId,
}: LogActivityParams) {
  const action = metadataAction(metadata);
  return prisma.activity.create({
    data: {
      // PE seam (fail-closed): no default tenant, ever. An explicit
      // tenantId wins; otherwise the ambient scope must provide one, and
      // outside any scope this THROWS rather than guessing.
      tenantId: tenantId ?? requireTenant().tenantId,
      type,
      ...(action ? { action } : {}),
      description,
      metadata: metadata ?? undefined,
      contactId: contactId ?? undefined,
      opportunityId: opportunityId ?? undefined,
      crewMemberId: crewMemberId ?? undefined,
      castMemberId: castMemberId ?? undefined,
      projectId: projectId ?? undefined,
    },
  });
}

export async function getProjectActivities(projectId: string, limit = 10) {
  return prisma.activity.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      type: true,
      description: true,
      metadata: true,
      createdAt: true,
    },
  });
}
