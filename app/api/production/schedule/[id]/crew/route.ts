import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { addCrewToShootDay } from "@/lib/shoot-day";

/** PE seam (C2): rateCents -> donor dollar `rate`, once at the boundary. */
function crewDonorShape<T extends { rateCents: number | null }>(row: T) {
  const { rateCents, ...rest } = row;
  return { ...rest, rate: rateCents === null ? null : rateCents / 100 };
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const assignments = await prisma.scheduleCrewAssignment.findMany({
      where: { scheduleDayId: id },
      orderBy: { callTime: "asc" },
    });

    return NextResponse.json(assignments.map(crewDonorShape));
  } catch (error) {
    logError({ route: "GET /api/production/schedule/[id]/crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    const scheduleDay = await prisma.scheduleDay.findFirst({ where: { id } });
    if (!scheduleDay) {
      return NextResponse.json({ error: "Schedule day not found" }, { status: 404 });
    }

    const entries = Array.isArray(body) ? body : [body];

    for (const entry of entries) {
      if (!entry.name || typeof entry.name !== "string" || !entry.name.trim()) {
        return NextResponse.json({ error: "Name is required for all entries" }, { status: 400 });
      }
      if (!entry.role || typeof entry.role !== "string" || !entry.role.trim()) {
        return NextResponse.json({ error: "Role is required for all entries" }, { status: 400 });
      }
    }

    // Route every crew assignment through addCrewToShootDay so the linked
    // CallSheet's CrewCall row stays in sync atomically. Direct writes to
    // ScheduleCrewAssignment used to skip the CallSheet side and silently
    // drift, leaving the distributable call sheet missing crew.
    if (entries.length === 1) {
      const entry = entries[0];
      const assignment = await addCrewToShootDay(id, {
        crewMemberId: entry.crewMemberId || null,
        name: entry.name.trim(),
        role: entry.role.trim(),
        callTime: entry.callTime?.trim() || null,
        rate: entry.rate != null ? Number(entry.rate) : null,
        notes: entry.notes?.trim() || null,
      });
      return NextResponse.json(assignment, { status: 201 });
    }

    const assignments = [];
    for (const entry of entries) {
      const assignment = await addCrewToShootDay(id, {
        crewMemberId: entry.crewMemberId || null,
        name: entry.name.trim(),
        role: entry.role.trim(),
        callTime: entry.callTime?.trim() || null,
        rate: entry.rate != null ? Number(entry.rate) : null,
        notes: entry.notes?.trim() || null,
      });
      assignments.push(assignment);
    }

    return NextResponse.json(assignments, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/schedule/[id]/crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
