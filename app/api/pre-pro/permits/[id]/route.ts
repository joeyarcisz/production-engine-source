import { PermitKind } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { logActivity } from "@/lib/activity";
import { adminDateInputSchema, normalizeAdminDateInput } from "@/lib/admin-date-input";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { getPreProPermitDetail } from "@/lib/pre-pro-permit-detail";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const UpdateSchema = z.object({
  locationId: z.string().nullable().optional(),
  kind: z.nativeEnum(PermitKind).optional(),
  authority: z.string().nullable().optional(),
  jurisdiction: z.string().min(1).optional(),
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

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;

  try {
    const permit = await getPreProPermitDetail(id);
    if (!permit) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(permit);
  } catch (error) {
    logError({ route: "GET /api/pre-pro/permits/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;

  try {
    const existing = await prisma.permit.findFirst({
      where: { id },
      select: { id: true, projectId: true, name: true, approvedAt: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedRefusal = await refuseIfProjectClosed(existing.projectId, "change a permit");
    if (closedRefusal) return closedRefusal;
    const body = UpdateSchema.parse(await request.json());
    if (body.locationId) {
      const location = await prisma.location.findFirst({
        where: { id: body.locationId },
        select: { id: true },
      });
      if (!location) {
        return NextResponse.json({ error: "Location not found" }, { status: 404 });
      }
    }

    const updated = await prisma.permit.update({
      where: { id },
      data: {
        ...(body.locationId !== undefined ? { locationId: body.locationId } : {}),
        ...(body.kind !== undefined ? { kind: body.kind } : {}),
        ...(body.authority !== undefined ? { authority: body.authority } : {}),
        ...(body.jurisdiction !== undefined ? { jurisdiction: body.jurisdiction } : {}),
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.permitNumber !== undefined ? { permitNumber: body.permitNumber } : {}),
        ...(body.feeCents !== undefined ? { feeCents: body.feeCents } : {}),
        ...(body.currency !== undefined ? { currency: body.currency } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.submittedAt !== undefined
          ? { submittedAt: normalizeAdminDateInput(body.submittedAt) }
          : {}),
        ...(body.approvedAt !== undefined
          ? { approvedAt: normalizeAdminDateInput(body.approvedAt) }
          : {}),
        ...(body.expiresAt !== undefined
          ? { expiresAt: normalizeAdminDateInput(body.expiresAt) }
          : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}),
      },
    });

    const wasJustApproved =
      body.approvedAt != null && existing.approvedAt === null;
    try {
      await logActivity({
        type: "updated",
        description: `Updated permit ${existing.name}`,
        projectId: existing.projectId,
        metadata: {
          action: wasJustApproved ? "approve_permit" : "update_permit",
          permitId: id,
        },
      });
    } catch (error) {
      logError({ route: "PATCH /api/pre-pro/permits/[id] (activity)" }, error);
    }

    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    logError({ route: "PATCH /api/pre-pro/permits/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;

  try {
    const existing = await prisma.permit.findFirst({
      where: { id },
      select: { id: true, projectId: true, name: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedRefusal = await refuseIfProjectClosed(existing.projectId, "remove a permit");
    if (closedRefusal) return closedRefusal;
    await prisma.permit.delete({ where: { id } });
    try {
      await logActivity({
        type: "updated",
        description: `Deleted permit ${existing.name}`,
        projectId: existing.projectId,
        metadata: { action: "delete", permitId: id },
      });
    } catch (error) {
      logError({ route: "DELETE /api/pre-pro/permits/[id] (activity)" }, error);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/pre-pro/permits/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
