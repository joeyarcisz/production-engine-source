import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { projectCrewSuggestions } from "@/lib/project-crew-suggestions";
import { withTenantRoute } from "@/lib/route-tenant";

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id } = await params;
    const ownershipError = await assertProjectTenant(id, auth.tenantId);
    if (ownershipError) return ownershipError;
    return NextResponse.json(await projectCrewSuggestions(id));
  } catch (error) {
    logError(
      { route: "GET /api/production/projects/[id]/crew/suggestions" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GETInner);
