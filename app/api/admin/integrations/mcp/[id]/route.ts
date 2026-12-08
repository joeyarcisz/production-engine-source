import { NextResponse } from "next/server";
import {
  deleteMcpConnection,
  updateMcpConnection,
} from "@/lib/mcp-connection-detail";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

type Context = { params: Promise<{ id: string }> };

async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id } = await params;
    const body = await request.json();
    const result = await updateMcpConnection(id, body);
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Connection not found" }, { status: 404 });
    }
    if (result.outcome === "invalid_url") {
      return NextResponse.json({ error: "Server URL must use https" }, { status: 400 });
    }
    if (result.outcome === "invalid_transport") {
      return NextResponse.json(
        { error: "Transport must be 'http' or 'sse'" },
        { status: 400 },
      );
    }
    if (result.outcome === "no_updates") {
      return NextResponse.json({ error: "No updates supplied" }, { status: 400 });
    }
    return NextResponse.json(result.connection);
  } catch (error) {
    logError({ route: "PATCH /api/admin/integrations/mcp/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id } = await params;
    const result = await deleteMcpConnection(id);
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Connection not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/admin/integrations/mcp/[id]" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
