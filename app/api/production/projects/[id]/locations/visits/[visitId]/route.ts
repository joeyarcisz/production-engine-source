import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { parseLocationVisitDate } from "@/lib/location-visits";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

/**
 * Rescheduling, completing and removing one visit.
 *
 * PATCH takes exactly the three fields the Locations tab writes: a new date, a
 * completion (or its reversal), and notes. Nothing here accepts a field with
 * no caller in the product, which is the shape that left permits stuck at
 * "Pending" for as long as it did.
 */

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; visitId: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id, visitId } = await params;

    const existing = await prisma.locationVisit.findFirst({
      where: { id: visitId, projectId: id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Visit not found" }, { status: 404 });
    }
    const closedRefusal = await refuseIfProjectClosed(id, "change a location visit");
    if (closedRefusal) return closedRefusal;

    const body = await request.json();

    let scheduledAt: Date | undefined;
    if (body.scheduledAt !== undefined) {
      const parsed = parseLocationVisitDate(body.scheduledAt);
      if (!parsed) {
        return NextResponse.json(
          { error: "scheduledAt must be a valid date" },
          { status: 400 }
        );
      }
      scheduledAt = parsed;
    }

    // completedAt is three-valued on the wire: absent leaves it alone, a date
    // completes the visit, and an explicit null reopens one marked complete by
    // mistake. Without the null case a wrong click would stick, since nothing
    // else writes this field.
    let completedAt: Date | null | undefined;
    if (Object.hasOwn(body, "completedAt")) {
      if (body.completedAt === null) {
        completedAt = null;
      } else {
        const parsed = parseLocationVisitDate(body.completedAt);
        if (!parsed) {
          return NextResponse.json(
            { error: "completedAt must be a valid date or null" },
            { status: 400 }
          );
        }
        completedAt = parsed;
      }
    }

    const visit = await prisma.locationVisit.update({
      where: { id: existing.id },
      data: {
        ...(scheduledAt === undefined ? {} : { scheduledAt }),
        ...(completedAt === undefined ? {} : { completedAt }),
        ...(typeof body.notes === "string"
          ? { notes: body.notes.trim() || null }
          : {}),
      },
    });

    return NextResponse.json(visit);
  } catch (error) {
    logError(
      { route: "PATCH /api/production/projects/[id]/locations/visits/[visitId]" },
      error
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; visitId: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id, visitId } = await params;

    const existing = await prisma.locationVisit.findFirst({
      where: { id: visitId, projectId: id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Visit not found" }, { status: 404 });
    }
    const closedRefusal = await refuseIfProjectClosed(id, "remove a location visit");
    if (closedRefusal) return closedRefusal;

    await prisma.locationVisit.delete({ where: { id: existing.id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    logError(
      {
        route: "DELETE /api/production/projects/[id]/locations/visits/[visitId]",
      },
      error
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
