import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { importProjectCrewToCallSheet } from "@/lib/project-crew-cascade";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const callSheet = await prisma.callSheet.findFirst({
      where: { id },
      select: { id: true, projectId: true, scheduleDayId: true },
    });

    if (!callSheet) {
      return NextResponse.json({ error: "Call sheet not found" }, { status: 404 });
    }

    const closedError = await refuseIfProjectClosed(callSheet.projectId, "import crew to this call sheet");
    if (closedError) return closedError;

    const { imported, skipped, total } = await importProjectCrewToCallSheet(callSheet);

    if (imported === 0) {
      return NextResponse.json({
        imported: 0,
        skipped: total,
        message: total === 0
          ? "No project crew to import. Add crew manually or choose saved crew."
          : "All project crew already on call sheet",
      });
    }

    return NextResponse.json({ imported, skipped }, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/import-crew" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
