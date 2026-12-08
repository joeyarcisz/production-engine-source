import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import {
  parseLocationVisitDate,
  parseLocationVisitType,
} from "@/lib/location-visits";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

/**
 * Scouts and recces against a project's linked locations.
 *
 * This replaces four routes over two byte-identical models (TechScout and
 * Recce). Neither collection had a GET, so even the API could not say what was
 * already on the calendar, and no UI called any of them.
 */

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;

    // Every visit on the project in one call. The Locations tab has the whole
    // project open and groups these by location itself, which keeps visits off
    // the heavier per-location payload the tab loads first.
    const visits = await prisma.locationVisit.findMany({
      where: { projectId: id },
      orderBy: { scheduledAt: "asc" },
    });

    return NextResponse.json(visits);
  } catch (error) {
    logError(
      { route: "GET /api/production/projects/[id]/locations/visits" },
      error
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const closedRefusal = await refuseIfProjectClosed(id, "schedule a location visit");
    if (closedRefusal) return closedRefusal;
    const body = await request.json();

    const type = parseLocationVisitType(body.type);
    if (!type) {
      return NextResponse.json(
        { error: "Type must be TECH_SCOUT or RECCE" },
        { status: 400 }
      );
    }

    const scheduledAt = parseLocationVisitDate(body.scheduledAt);
    if (typeof body.locationId !== "string" || !scheduledAt) {
      return NextResponse.json(
        { error: "locationId and a valid scheduledAt are required" },
        { status: 400 }
      );
    }

    // A visit belongs to a location this project actually uses. Scheduling
    // against an unlinked one would file it somewhere the tab never renders.
    const linked = await prisma.projectLocation.findFirst({
      where: { projectId: id, locationId: body.locationId },
      select: { id: true },
    });
    if (!linked) {
      return NextResponse.json(
        { error: "Location must be linked to this project" },
        { status: 409 }
      );
    }

    const visit = await prisma.locationVisit.create({
      // Unchecked: the tenancy extension stamps the SCALAR tenantId.
      data: {
        tenantId: auth.tenantId,
        projectId: id,
        locationId: body.locationId,
        type,
        scheduledAt,
        notes: typeof body.notes === "string" ? body.notes.trim() || null : null,
      },
    });

    return NextResponse.json(visit, { status: 201 });
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/locations/visits" },
      error
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
