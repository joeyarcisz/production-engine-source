/**
 * Availability state for the whole roster, one request per ProjectCrew line.
 *
 * The Crew & Pay table loads this once and re-loads after a send, rather than
 * threading availability through the already-large project detail payload
 * (which two separate selects would have to keep in sync). Same split the call
 * sheet distribution worklist uses.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { buildShareUrl } from "@/lib/share-tokens";
import { serializeAvailabilityRequest } from "@/lib/crew-availability-view";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id: projectId } = await params;
    const project = await prisma.project.findFirst({
      where: { id: projectId, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const rows = await prisma.crewAvailabilityRequest.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(
      {
        requests: rows.map((row) =>
          serializeAvailabilityRequest(row, buildShareUrl("/avail", row.token, request)),
        ),
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/crew/availability" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
