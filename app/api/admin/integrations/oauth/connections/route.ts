import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { listOAuthConnections } from "@/lib/oauth/server";

/** Apps connected to this workspace by signing in (Claude and other MCP clients). */
async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ connections: await listOAuthConnections() });
}

export const GET = withTenantRoute(GETInner);
