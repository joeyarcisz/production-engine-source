import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import {
  getShootDay,
  updateShootDay,
  syncShootDay,
  type UpdateShootDayInput,
} from "@/lib/shoot-day";

async function GET_inner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const shootDay = await getShootDay(id);
    if (!shootDay) {
      return NextResponse.json({ error: "Shoot day not found" }, { status: 404 });
    }
    return NextResponse.json(shootDay);
  } catch (err) {
    logError({ route: "GET /api/production/shoot-days/[id]" }, err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = (await request.json()) as UpdateShootDayInput & {
      sync?: boolean;
    };

    const existing = await getShootDay(id);
    if (!existing) {
      return NextResponse.json({ error: "Shoot day not found" }, { status: 404 });
    }

    // Client-supplied RELATION FK, validated in the caller's tenant before it
    // reaches the write. updateShootDay (lib/shoot-day) copies body.locationId
    // onto BOTH the ScheduleDay and the CallSheet, and schedule/route.ts +
    // callsheets/[id]/route.ts `include: { location: true }`, so a foreign id
    // here reads another tenant's location name and address straight back out.
    // Mirrors the identical check in production/schedule/[id]/route.ts.
    if (!body.sync && body.locationId !== undefined) {
      const locationId =
        typeof body.locationId === "string" && body.locationId.trim()
          ? body.locationId.trim()
          : null;
      const denied = await assertRelationTenant(prisma.location, locationId);
      if (denied) return denied;
      if (
        locationId &&
        !(await prisma.projectLocation.findFirst({
          where: { projectId: existing.projectId, locationId },
          select: { id: true },
        }))
      ) {
        return NextResponse.json(
          { error: "Location must be linked to this project" },
          { status: 409 },
        );
      }
    }

    const updated = body.sync
      ? await syncShootDay(id)
      : await updateShootDay(id, body);

    try {
      await logActivity({
        type: "updated",
        description: body.sync
          ? "Reconciled shoot day fields"
          : "Updated shoot day",
        projectId: updated.projectId,
        metadata: {
          scheduleDayId: id,
          hasCallSheet: updated.callSheet !== null,
          sync: body.sync === true,
        },
      });
    } catch (actErr) {
      logError(
        { route: "PATCH /api/production/shoot-days/[id] (activity)" },
        actErr,
      );
    }

    return NextResponse.json(updated);
  } catch (err) {
    logError({ route: "PATCH /api/production/shoot-days/[id]" }, err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
