import { PermitKind } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { logActivity } from "@/lib/activity";
import { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { formatZodError } from "@/lib/validations";

const CreateSchema = z.object({
  projectId: z.string().min(1),
  locationId: z.string().nullable().optional(),
  projectLocationId: z.string().nullable().optional(),
  kind: z.nativeEnum(PermitKind),
  jurisdiction: z.string().min(1).optional(),
  authority: z.string().nullable().optional(),
  name: z.string().min(1).optional(),
  permitNumber: z.string().nullable().optional(),
  feeCents: z.number().int().nullable().optional(),
  currency: z.string().optional(),
  status: z.string().optional(),
  submittedAt: adminDateInputSchema.nullable().optional(),
  approvedAt: adminDateInputSchema.nullable().optional(),
  expiresAt: adminDateInputSchema.nullable().optional(),
  notes: z.string().nullable().optional(),
});

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = CreateSchema.parse(await request.json());
    const project = await prisma.project.findFirst({
      where: { id: body.projectId, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    let locationId = body.locationId ?? null;
    if (body.projectLocationId) {
      const projectLocation = await prisma.projectLocation.findFirst({
        where: { id: body.projectLocationId, projectId: body.projectId },
        select: { id: true, locationId: true },
      });
      if (!projectLocation) {
        return NextResponse.json(
          { error: "Project location not found" },
          { status: 404 },
        );
      }
      locationId ??= projectLocation.locationId;
    }
    if (locationId) {
      const location = await prisma.location.findFirst({
        where: { id: locationId },
        select: { id: true },
      });
      if (!location) {
        return NextResponse.json({ error: "Location not found" }, { status: 404 });
      }
    }

    const jurisdiction = body.jurisdiction ?? body.authority?.trim() ?? "";
    if (!jurisdiction) {
      return NextResponse.json(
        { error: "jurisdiction is required" },
        { status: 400 },
      );
    }
    const name = body.name ?? jurisdiction;
    const permit = await prisma.permit.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId: body.projectId,
        projectLocationId: body.projectLocationId ?? null,
        locationId,
        kind: body.kind,
        authority: body.authority?.trim() || jurisdiction,
        jurisdiction,
        name,
        permitNumber: body.permitNumber ?? null,
        status: body.status ?? "draft",
        feeCents: body.feeCents ?? null,
        currency: body.currency ?? "USD",
        submittedAt: normalizeAdminDateInput(body.submittedAt),
        approvedAt: normalizeAdminDateInput(body.approvedAt),
        expiresAt: normalizeAdminDateInput(body.expiresAt),
        notes: body.notes ?? null,
      },
      include: {
        location: { select: { id: true, name: true } },
        requirements: true,
        _count: { select: { requirements: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Added permit ${name}`,
        projectId: body.projectId,
        metadata: { action: "create_permit", permitId: permit.id, kind: body.kind },
      });
    } catch (error) {
      logError({ route: "POST /api/pre-pro/permits (activity)" }, error);
    }

    return NextResponse.json(permit, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    logError({ route: "POST /api/pre-pro/permits" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const kind = url.searchParams.get("kind") ?? undefined;
  const jurisdiction = url.searchParams.get("jurisdiction") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;
  const now = new Date();

  try {
    const permits = await prisma.permit.findMany({
      where: {
        project: { deletedAt: null },
        ...(projectId ? { projectId } : {}),
        ...(kind ? { kind: kind as PermitKind } : {}),
        ...(jurisdiction ? { jurisdiction } : {}),
        ...(status === "approved"
          ? { approvedAt: { not: null } }
          : status === "pending"
            ? { approvedAt: null }
            : status === "expired"
              ? { expiresAt: { lt: now } }
              : status
                ? { status }
                : {}),
      },
      include: {
        project: { select: { id: true, name: true } },
        location: { select: { id: true, name: true } },
        requirements: { orderBy: { sortOrder: "asc" } },
        _count: { select: { requirements: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    return NextResponse.json(permits);
  } catch (error) {
    logError({ route: "GET /api/pre-pro/permits" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
