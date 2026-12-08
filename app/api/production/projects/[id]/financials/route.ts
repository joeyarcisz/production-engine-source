import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { getWrapProject } from "@/lib/wrap-access";
import {
  getProjectFinancials,
  suggestedBillingAction,
} from "@/lib/project-financials";
import { withTenantRoute } from "@/lib/route-tenant";

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  try {
    const { id } = await params;
    // Closed or not: closing writes deletedAt to hide the row from lists,
    // and this is a read. The wrap page of a closed project asked here and
    // got a 404, which it showed as "Could not load billing actions".
    const project = await getWrapProject(id);
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const financials = await getProjectFinancials(id);
    return NextResponse.json({
      financials,
      suggestedAction: suggestedBillingAction(financials),
    });
  } catch (error) {
    logError(
      { route: "GET /api/production/projects/[id]/financials" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GET_inner);
