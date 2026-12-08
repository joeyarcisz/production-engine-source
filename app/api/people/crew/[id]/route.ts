import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { dollarsToCents } from "@/lib/money-fields";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { crewWriteSchema, formatZodError, normalizeAdminDateInput } from "@/lib/validations";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    // CrewMember is tenant-scoped (Phase 2 directory split): tenants only
    // see their own crew, plus the universally-shared seed network.
    const crewMember = await prisma.crewMember.findFirst({
      where: { id },
      include: { activities: { orderBy: { createdAt: "desc" }, take: 50 } },
    });

    if (!crewMember) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(crewMember);
  } catch (error) {
    logError({ route: "GET /api/people/crew/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const parsed = crewWriteSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodError(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;

    // findFirst (not findUnique) so the tenant extension scopes by tenantId.
    const existing = await prisma.crewMember.findFirst({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name.trim();
    if (body.role !== undefined) data.role = body.role.trim();
    if (body.email !== undefined) {
      const newEmail = body.email ? body.email.trim() : null;
      if (newEmail !== (existing.email ?? null)) data.email = newEmail;
    }
    if (body.phone !== undefined) data.phone = body.phone ? body.phone.trim() : null;
    // PE seam (C2): the form sends dollars; integer cents at the boundary.
    if (body.dayRate !== undefined) data.dayRateCents = dollarsToCents(body.dayRate ?? null);
    if (body.kitFee !== undefined) data.kitFeeCents = dollarsToCents(body.kitFee ?? null);
    if (body.notes !== undefined) data.notes = body.notes?.trim() || null;
    if (body.city !== undefined) data.city = body.city?.trim() || null;
    if (body.state !== undefined) data.state = body.state?.trim() || null;
    if (body.website !== undefined) data.website = body.website?.trim() || null;
    if (body.instagram !== undefined) data.instagram = body.instagram?.trim() || null;
    if (body.imdb !== undefined) data.imdb = body.imdb?.trim() || null;
    if (body.w9OnFile !== undefined) data.w9OnFile = body.w9OnFile;
    if (body.taxClassification !== undefined) data.taxClassification = body.taxClassification ?? null;
    if (body.ndaOnFile !== undefined) data.ndaOnFile = body.ndaOnFile;
    if (body.rating !== undefined) data.rating = body.rating ?? null;
    if (body.tags !== undefined) data.tags = body.tags?.trim() || null;
    if (body.metroArea !== undefined) data.metroArea = body.metroArea?.trim() || null;
    if (body.canonicalDepartment !== undefined)
      data.canonicalDepartment = body.canonicalDepartment?.trim() || null;
    if (body.priorityTier !== undefined) data.priorityTier = body.priorityTier ?? null;
    if (body.lastBooked !== undefined) data.lastBooked = normalizeAdminDateInput(body.lastBooked);
    if (body.archived !== undefined) data.deletedAt = body.archived ? new Date() : null;
    // Phase 2 directory split: tenants can publish their own crew to the
    // network (isShared=true) or keep them private. Tenants cannot edit
    // OTHER tenants' rows, the Prisma extension would let updates
    // through here (update-by-unique-key isn't tenant-scoped), so we
    // verify ownership before applying.
    if (body.isShared !== undefined) {
      const currentTenantId = requireTenant().tenantId;
      if (currentTenantId && existing.tenantId !== currentTenantId) {
        return NextResponse.json(
          { error: "Cannot modify another tenant's crew member" },
          { status: 403 },
        );
      }
      data.isShared = Boolean(body.isShared);
    }

    const crewMember = await prisma.crewMember.update({
      where: { id },
      data,
    });

    try {
      await logActivity({
        type: "updated",
        description: "Updated crew member",
        crewMemberId: id,
      });
    } catch (activityError) {
      logError({ route: "PATCH /api/people/crew/[id] (activity)" }, activityError);
    }

    return NextResponse.json(crewMember);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    // Audit 2026-05-18 P1-10: email collision is a 409, not a 500.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Email already on file." },
        { status: 409 },
      );
    }
    logError({ route: "PATCH /api/people/crew/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    // Verify ownership before delete: the tenant Prisma extension does NOT
    // auto-scope delete-by-unique-key. findFirst applies tenantId scoping;
    // if the row belongs to another tenant, treat as not-found.
    const existing = await prisma.crewMember.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Soft-delete only. Hard-delete cascades into Bookings, Holds, and
    // StartworkPackets, which is rarely the intent. Use deletedAt to remove
    // the row from default lists while preserving relationships.
    await prisma.crewMember.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Deleted crew member",
        crewMemberId: id,
        metadata: { action: "delete" },
      });
    } catch (activityError) {
      logError({ route: "DELETE /api/people/crew/[id] (activity)" }, activityError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logError({ route: "DELETE /api/people/crew/[id]" }, error);
    return NextResponse.json({ error: "Failed to delete crew member" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
