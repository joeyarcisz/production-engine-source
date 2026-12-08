/**
 * The calendar hold itself: an all-day tentative VEVENT for the work dates.
 *
 * Offered on /avail/[token] once the crew member says yes, so "accept a
 * calendar hold" is a real thing they can do rather than a figure of speech.
 * Token-gated and public for the same reason the answer endpoint is.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveCrewAvailabilityToken } from "@/lib/public-tokens";
import { logError } from "@/lib/logger";
import { isShareExpired, buildShareUrl } from "@/lib/share-tokens";
import { buildHoldIcs } from "@/lib/crew-availability";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";

async function GET_inner(
  request: Request,
  requestId: string,
) {
  try {
    // A closed or deleted job's link is shut: no calendar hold.
    const record = await prisma.crewAvailabilityRequest.findFirst({
      where: { id: requestId, project: { deletedAt: null } },
      include: { project: { select: { name: true } } },
    });

    if (!record || record.revokedAt) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (isShareExpired(record.expiresAt)) {
      return NextResponse.json({ error: "This link has expired" }, { status: 410 });
    }

    const ics = buildHoldIcs({
      uid: `crew-hold-${record.id}@production-engine.com`,
      projectTitle: record.project.name,
      role: record.role,
      locationName: record.locationName,
      startDate: record.startDate,
      endDate: record.endDate,
      url: buildShareUrl("/avail", record.token, request),
    });

    if (!ics) {
      return NextResponse.json(
        { error: "This job has no dates set yet." },
        { status: 404 },
      );
    }

    const filename = `hold-${record.token.slice(0, 8)}.ics`;
    return new NextResponse(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    logError({ route: "GET /api/avail/public/[token]/calendar" }, error);
    return NextResponse.json({ error: "Failed to build hold" }, { status: 500 });
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const rateCheck = await rateLimitGuard(RATE_LIMITS.publicDocLookup);
  if (rateCheck.blocked) return rateCheck.response;

  const { token } = await params;
  const resolved = await resolveCrewAvailabilityToken(token);
  if (!resolved) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return withTenant({ tenantId: resolved.tenantId }, () =>
    GET_inner(request, resolved.requestId),
  );
}
