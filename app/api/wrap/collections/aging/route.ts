import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { compileAgingSnapshot } from "@/lib/collections";

async function GETInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;

  try {
    const snapshot = await compileAgingSnapshot(
      projectId ? { projectId } : {},
    );
    return NextResponse.json(snapshot);
  } catch (error) {
    logError({ route: "GET /api/wrap/collections/aging" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
