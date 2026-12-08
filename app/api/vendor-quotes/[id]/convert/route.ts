import { NextResponse } from "next/server";

import { logActivity } from "@/lib/activity";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { convertVendorQuote } from "@/lib/vendor-quote-lifecycle";

async function POSTInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const result = await convertVendorQuote(id);
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.outcome === "project_required") {
      return NextResponse.json(
        { error: "Quote must be tied to a project before converting" },
        { status: 400 },
      );
    }
    if (result.outcome === "invalid") {
      return NextResponse.json(
        { error: `Cannot convert from ${result.from}` },
        { status: 409 },
      );
    }
    if (result.outcome === "concurrent") {
      return NextResponse.json(
        { error: "Quote was already converted" },
        { status: 409 },
      );
    }
    try {
      await logActivity({
        type: "updated",
        description: "Converted quote to commitment",
        projectId: result.projectId,
        metadata: { action: "convert" },
      });
    } catch (error) {
      logError({ route: "POST /api/vendor-quotes/[id]/convert (activity)" }, error);
    }
    return NextResponse.json(result.commitment, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/vendor-quotes/[id]/convert" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
