import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { EXAMPLE_ID_PREFIX, EXCLUDE_EXAMPLE_PROJECT_WHERE } from "@/lib/example-project";

async function GETInner() {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;

  try {
    const pending = await prisma.estimate.findMany({
      where: {
        clientRespondedAt: { not: null },
        responseAcknowledged: false,
        // This is a nav badge, not a list, so the guided example's own
        // estimate must never nag a new workspace forever with a reply that
        // was never actually sent.
        OR: [
          { projectId: null, id: { not: { startsWith: EXAMPLE_ID_PREFIX } } },
          { project: { deletedAt: null, ...EXCLUDE_EXAMPLE_PROJECT_WHERE } },
        ],
      },
      select: { id: true, status: true },
    });

    const count = pending.length;
    const hasRevisions = pending.some(
      (estimate) => estimate.status === "REVISION_REQUESTED",
    );

    return NextResponse.json({ count, hasRevisions });
  } catch (error) {
    logError(
      { route: "GET /api/admin/estimates/pending-responses-count" },
      error,
    );
    return NextResponse.json({ count: 0, hasRevisions: false });
  }
}

export const GET = withTenantRoute(GETInner);
