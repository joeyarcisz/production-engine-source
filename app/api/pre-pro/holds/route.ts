import { NextResponse } from "next/server";
import { z } from "zod";
import type { BookingResourceType, Prisma } from "@prisma/client";
import {
  adminDateInputSchema,
  normalizeAdminDateInput,
} from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { resourceBelongsToTenant } from "@/lib/booking-resource";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { assertValidWindow } from "@/lib/hold-status-machine";
import { resolveCrewMemberForProjectCrew } from "@/lib/people/crew-person-link";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { zodMessage } from "@/lib/zod-message";

const resourceTypes = [
  "PERSON",
  "VENDOR",
  "LOCATION",
  "EQUIPMENT",
  "TRAVEL",
  "OTHER",
] as const;

const CreateSchema = z.object({
  projectId: z.string().min(1),
  resourceType: z.enum(resourceTypes),
  // Either identifies the subject. A crew member picked from the directory
  // arrives as `resourceId`; one typed straight onto the project has no
  // directory record yet and arrives as `projectCrewId`, which #180 resolves
  // below. Requiring `resourceId` alone is what made the holds page offer an
  // option that always 400'd.
  resourceId: z.string().min(1).nullable().optional(),
  projectCrewId: z.string().min(1).nullable().optional(),
  startDate: adminDateInputSchema.optional(),
  endDate: adminDateInputSchema.optional(),
  reason: z.string().optional(),
  ownerUserId: z.string().optional(),
  expiresAt: z.string().nullable().optional(),
});

async function ownerBelongsToTenant(
  ownerUserId: string | null | undefined,
  tenantId: string,
) {
  if (!ownerUserId) return true;
  return Boolean(
    await prisma.membership.findFirst({
      where: { tenantId, clerkUserId: ownerUserId, status: "ACTIVE" },
      select: { id: true },
    }),
  );
}

/**
 * The typed FK the hold hangs on, resolved by a read inside the caller's own
 * tenant rather than trusted from the id the request sent. resourceBelongsToTenant
 * has already accepted the id, so each read below is redundant at runtime, but
 * the redundant read is what makes the FK provably in-tenant AT THE WRITE, and a
 * hold attached to another workspace's vendor is readable back through any
 * include. Only the PERSON branch checked itself before; the other three, and
 * the castMember fallback, took the id on faith.
 */
async function typedResourceColumns(
  tenantId: string,
  resourceType: BookingResourceType,
  resourceId: string,
): Promise<Partial<Prisma.HoldUncheckedCreateInput>> {
  if (resourceType === "VENDOR") {
    const vendor = await prisma.vendor.findFirst({
      where: { id: resourceId, tenantId },
      select: { id: true },
    });
    return vendor ? { vendorId: resourceId } : {};
  }
  if (resourceType === "LOCATION") {
    const location = await prisma.location.findFirst({
      where: { id: resourceId, tenantId },
      select: { id: true },
    });
    return location ? { locationId: resourceId } : {};
  }
  if (resourceType === "EQUIPMENT") {
    const item = await prisma.gearItem.findFirst({
      where: { id: resourceId, tenantId },
      select: { id: true },
    });
    return item ? { gearItemId: resourceId } : {};
  }
  if (resourceType === "PERSON") {
    const crew = await prisma.crewMember.findFirst({
      where: { id: resourceId, tenantId },
      select: { id: true },
    });
    if (crew) return { crewMemberId: resourceId };
    const cast = await prisma.castMember.findFirst({
      where: { id: resourceId, tenantId },
      select: { id: true },
    });
    return cast ? { castMemberId: resourceId } : {};
  }
  return {};
}

async function POSTInner(request: Request) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;

  const parsed = CreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );

  const { tenantId } = requireTenant();
  // A hold may now carry no dates at all, but a window that IS supplied still
  // has to be a real one: an unparseable date, or an end on or before its
  // start, is not a hold anybody can act on.
  const startDate = normalizeAdminDateInput(parsed.data.startDate);
  const endDate = normalizeAdminDateInput(parsed.data.endDate);
  if (startDate && endDate) {
    try {
      assertValidWindow(startDate, endDate);
    } catch {
      return NextResponse.json(
        { error: "A valid UTC window is required" },
        { status: 400 },
      );
    }
  }
  const project = await prisma.project.findFirst({
    where: { id: parsed.data.projectId },
    select: { id: true },
  });
  if (!project)
    return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const closedRefusal = await refuseIfProjectClosed(project.id, "place a hold");
  if (closedRefusal) return closedRefusal;

  // A hand-added crew row carries no directory id. Resolve one, creating and
  // linking it when needed, so the option the holds page offered actually
  // places a hold. The resolver reads inside the caller's tenant, so a
  // projectCrewId from another workspace comes back null rather than linking.
  let resourceId = parsed.data.resourceId ?? null;
  if (!resourceId && parsed.data.projectCrewId) {
    const link = await resolveCrewMemberForProjectCrew(
      parsed.data.projectCrewId,
      tenantId,
    );
    if (!link) {
      return NextResponse.json(
        {
          error:
            "That crew member is no longer on this project, so the hold cannot be placed.",
        },
        { status: 404 },
      );
    }
    resourceId = link.crewMemberId;
  }
  if (!resourceId) {
    return NextResponse.json(
      { error: "Pick the resource to hold." },
      { status: 400 },
    );
  }

  if (
    !(await resourceBelongsToTenant(
      prisma,
      tenantId,
      parsed.data.resourceType,
      resourceId,
    ))
  ) {
    return NextResponse.json({ error: "Resource not found" }, { status: 400 });
  }
  if (!(await ownerBelongsToTenant(parsed.data.ownerUserId, tenantId))) {
    return NextResponse.json({ error: "Owner not found" }, { status: 404 });
  }

  try {
    const typedColumns = await typedResourceColumns(
      tenantId,
      parsed.data.resourceType,
      resourceId,
    );
    const hold = await prisma.hold.create({
      data: {
        tenantId,
        projectId: parsed.data.projectId,
        resourceType: parsed.data.resourceType,
        resourceId,
        ...typedColumns,
        startDate,
        endDate,
        reason: parsed.data.reason ?? null,
        ownerUserId: parsed.data.ownerUserId ?? null,
        expiresAt: parsed.data.expiresAt
          ? new Date(parsed.data.expiresAt)
          : null,
      },
    });
    return NextResponse.json(hold, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/pre-pro/holds" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const resourceType = url.searchParams.get("resourceType") ?? undefined;
  const resourceId = url.searchParams.get("resourceId") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;

  try {
    const holds = await prisma.hold.findMany({
      where: {
        project: { deletedAt: null },
        ...(projectId ? { projectId } : {}),
        ...(resourceType
          ? { resourceType: resourceType as BookingResourceType }
          : {}),
        ...(resourceId ? { resourceId } : {}),
        ...(status ? { status: status as never } : {}),
      },
      include: {
        project: { select: { id: true, name: true } },
        ownerUser: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return NextResponse.json(
      holds.map(({ project, ...hold }) => ({
        ...hold,
        project: project ? { id: project.id, title: project.name } : null,
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/pre-pro/holds" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
