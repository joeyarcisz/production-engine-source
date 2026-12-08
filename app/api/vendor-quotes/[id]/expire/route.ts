import { NextResponse } from "next/server";

import { logActivity } from "@/lib/activity";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { canTransitionQuote } from "@/lib/vendor-commitment-status";

async function POSTInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const quote = await prisma.vendorQuote.findFirst({ where: { id } });
    if (!quote)
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!canTransitionQuote(quote.status, "expired")) {
      return NextResponse.json(
        { error: `Cannot expire from ${quote.status}` },
        { status: 409 },
      );
    }
    const updated = await prisma.vendorQuote.update({
      where: { id },
      data: { status: "expired" },
    });
    try {
      await logActivity({
        type: "updated",
        description: "Expired vendor quote",
        projectId: quote.projectId ?? undefined,
        metadata: { action: "expire" },
      });
    } catch (error) {
      logError(
        { route: "POST /api/vendor-quotes/[id]/expire (activity)" },
        error,
      );
    }
    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "POST /api/vendor-quotes/[id]/expire" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
