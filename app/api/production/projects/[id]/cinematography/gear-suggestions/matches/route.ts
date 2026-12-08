import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { decodeGearMetadata } from "@/lib/cinematography-plans";
import { matchInventoryForProjectSuggestions } from "@/lib/gear-inventory-match";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id: projectId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;

  try {
    const suggestions = await prisma.cinematographyGearSuggestion.findMany({
      where: {
        tenantId: auth.tenantId,
        plan: { projectId },
        status: { not: "ignored" },
      },
      select: { id: true, name: true, rationale: true },
    });
    const matches = await matchInventoryForProjectSuggestions({
      tenantId: auth.tenantId,
      projectId,
      suggestions: suggestions.map((suggestion) => ({
        id: suggestion.id,
        itemName: suggestion.name,
        category: decodeGearMetadata(suggestion.rationale).category,
      })),
    });
    return NextResponse.json({ matches });
  } catch (error) {
    logError(
      {
        route:
          "GET /api/production/projects/[id]/cinematography/gear-suggestions/matches",
      },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
