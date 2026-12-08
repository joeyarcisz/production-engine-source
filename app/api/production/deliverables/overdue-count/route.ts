import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner() {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const now = new Date();

    // Condition 1: draftDueDate is in the past AND status is still BRIEFED or CONCEPT_APPROVED
    const overdueDrafts = await prisma.influencerDeliverable.count({
      where: {
        draftDueDate: { lt: now },
        status: { in: ["BRIEFED", "CONCEPT_APPROVED"] },
      },
    });

    // Condition 2: goLiveDate is in the past AND status is NOT in terminal statuses
    const overdueGoLive = await prisma.influencerDeliverable.count({
      where: {
        goLiveDate: { lt: now },
        status: { notIn: ["POSTED", "METRICS_DUE", "METRICS_RECEIVED", "CLOSED"] },
      },
    });

    return NextResponse.json({ overdueCount: overdueDrafts + overdueGoLive });
  } catch (error) {
    logError({ route: "GET /api/production/deliverables/overdue-count" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
