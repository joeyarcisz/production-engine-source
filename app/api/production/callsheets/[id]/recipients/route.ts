/**
 * Producer-facing call-sheet distribution status. Powers the "who has viewed /
 * confirmed / bounced" worklist on the call sheet detail page. Admin-only; the
 * worklist polls this for auto-refresh.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { formatCallTime } from "@/lib/call-sheet-recipients";
import { buildShareUrl } from "@/lib/share-tokens";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;

    // Tenant check via the parent call sheet: findFirst is auto-scoped, so a
    // cross-tenant id returns null and we 404 before reading any recipients.
    const callSheet = await prisma.callSheet.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!callSheet) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const rows = await prisma.callSheetRecipient.findMany({
      where: { callSheetId: id, revokedAt: null },
      orderBy: { createdAt: "asc" },
    });

    const recipients = rows.map((r) => ({
      id: r.id,
      name: r.name,
      role: r.sourceLabel,
      call: formatCallTime(r.personalCall),
      // Phone (for tap-to-text) and the ready-built /cs link, so the producer
      // can text a recipient their personalized confirm link from their phone.
      phone: r.phone,
      url: buildShareUrl("cs", r.token, request),
      failed:
        r.emailStatus === "bounced" ||
        r.emailStatus === "failed" ||
        r.emailStatus === "complained",
      emailStatus: r.emailStatus,
      viewed: r.firstViewedAt != null,
      lastViewedAt: r.lastViewedAt?.toISOString() ?? null,
      confirmed: r.confirmStatus === "confirmed",
      confirmedAt: r.confirmedAt?.toISOString() ?? null,
    }));

    return NextResponse.json({ recipients });
  } catch (error) {
    logError(
      { route: "GET /api/production/callsheets/[id]/recipients" },
      error,
    );
    return NextResponse.json(
      { error: "Failed to load recipients" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
