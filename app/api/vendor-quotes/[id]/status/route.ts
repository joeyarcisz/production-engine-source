import { NextResponse } from "next/server";
import { z } from "zod";

import { logActivity } from "@/lib/activity";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";
import { transitionVendorQuote } from "@/lib/vendor-quote-lifecycle";

const UpdateSchema = z.object({
  status: z.enum(["open", "accepted", "rejected"]),
});

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const body = UpdateSchema.parse(await request.json());
    const result = await transitionVendorQuote(id, body.status);
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.outcome === "invalid") {
      return NextResponse.json(
        { error: `Cannot move quote from ${result.from} to ${result.to}` },
        { status: 409 },
      );
    }
    if (result.outcome === "concurrent") {
      return NextResponse.json(
        { error: "Quote status changed in another request" },
        { status: 409 },
      );
    }
    try {
      await logActivity({
        type: "updated",
        description: `Vendor quote ${body.status}`,
        projectId: result.projectId ?? undefined,
        metadata: { action: body.status },
      });
    } catch (error) {
      logError(
        { route: "POST /api/vendor-quotes/[id]/status (activity)" },
        error,
      );
    }
    return NextResponse.json(result.quote);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/vendor-quotes/[id]/status" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
