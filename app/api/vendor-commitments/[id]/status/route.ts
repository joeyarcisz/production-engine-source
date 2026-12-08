import { NextResponse } from "next/server";
import { z } from "zod";

import { logActivity } from "@/lib/activity";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { transitionVendorCommitment } from "@/lib/vendor-commitment-detail";
import { formatZodError } from "@/lib/validations";

const UpdateSchema = z.object({
  // `booked` is the rung out of `proposed`. COMMITMENT_TRANSITIONS decides
  // legality, so an illegal move is a 409 here rather than a 400.
  status: z.enum(["booked", "active", "fulfilled"]),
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
    const result = await transitionVendorCommitment(id, body.status);
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.outcome === "invalid") {
      return NextResponse.json(
        { error: `Cannot move commitment from ${result.from} to ${result.to}` },
        { status: 409 },
      );
    }
    if (result.outcome === "concurrent") {
      return NextResponse.json(
        { error: "Commitment status changed in another request" },
        { status: 409 },
      );
    }
    const updated = await prisma.vendorCommitment.findFirst({ where: { id } });
    try {
      await logActivity({
        type: "updated",
        description: `Vendor commitment ${body.status}`,
        projectId: updated?.projectId,
        metadata: { action: body.status },
      });
    } catch (error) {
      logError(
        { route: "POST /api/vendor-commitments/[id]/status (activity)" },
        error,
      );
    }
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    logError({ route: "POST /api/vendor-commitments/[id]/status" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POSTInner);
