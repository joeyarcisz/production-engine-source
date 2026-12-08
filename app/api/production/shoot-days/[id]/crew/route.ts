import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import {
  addCrewToShootDay,
  getShootDay,
  type AddCrewInput,
} from "@/lib/shoot-day";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = (await request.json()) as AddCrewInput;

    if (!body.name || typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json(
        { error: "Crew member name is required" },
        { status: 400 },
      );
    }
    if (!body.role || typeof body.role !== "string" || !body.role.trim()) {
      return NextResponse.json(
        { error: "Crew role is required" },
        { status: 400 },
      );
    }

    const existing = await getShootDay(id);
    if (!existing) {
      return NextResponse.json({ error: "Shoot day not found" }, { status: 404 });
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.crewMember, body.crewMemberId ?? null);
    if (deniedRelation) return deniedRelation;

    const crew = await addCrewToShootDay(id, {
      crewMemberId: body.crewMemberId ?? null,
      name: body.name.trim(),
      role: body.role.trim(),
      callTime: body.callTime ?? null,
      rate: body.rate ?? null,
      notes: body.notes ?? null,
    });

    try {
      await logActivity({
        type: "created",
        description: `Added ${crew.name} (${crew.role}) to shoot day`,
        projectId: existing.projectId,
        metadata: {
          scheduleDayId: id,
          crewAssignmentId: crew.id,
          syncedToCallSheet: existing.callSheet !== null,
        },
      });
    } catch (actErr) {
      logError(
        { route: "POST /api/production/shoot-days/[id]/crew (activity)" },
        actErr,
      );
    }

    return NextResponse.json(crew, { status: 201 });
  } catch (err) {
    logError({ route: "POST /api/production/shoot-days/[id]/crew" }, err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
