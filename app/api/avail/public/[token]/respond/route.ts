/**
 * Public, token-gated availability answer.
 *
 * A crew member taps Available / Tentative / Not available on /avail/[token]
 * and this records it. The capability is the high-entropy token in the URL;
 * there is no admin session.
 *
 * Lives under a `public` path segment so proxy.ts allows it without the
 * workspace session gate, same class as /api/cs/public/[token]/confirm.
 *
 * Answering `available` also advances the roster line to `held`, which is the
 * whole point of the first touch. The transition rule lives in
 * lib/crew-availability so it is testable and so a stale link cannot walk an
 * already-booked crew member backwards.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveCrewAvailabilityToken } from "@/lib/public-tokens";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { isShareExpired } from "@/lib/share-tokens";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import {
  isCrewAvailabilityAnswer,
  nextBookingStatusForResponse,
} from "@/lib/crew-availability";
import { syncProjectCrewToBudgetLine } from "@/lib/project-crew-sync";

async function POST_inner(
  request: Request,
  requestId: string,
) {
  try {
    const body = await request.json().catch(() => ({}));

    // Validate explicitly rather than coercing: a typo must not silently record
    // an answer the crew member did not give.
    if (!isCrewAvailabilityAnswer(body?.response)) {
      return NextResponse.json({ error: "Invalid response" }, { status: 400 });
    }
    const answer = body.response;
    const note =
      typeof body?.note === "string"
        ? body.note.trim().slice(0, 500) || null
        : null;

    // A closed or deleted job's link is shut: 404, and nothing is recorded
    // (no answer, no move to held, no budget sync).
    const record = await prisma.crewAvailabilityRequest.findFirst({
      where: { id: requestId, project: { deletedAt: null } },
      include: { projectCrew: { select: { id: true, bookingStatus: true } } },
    });

    if (!record || record.revokedAt) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (isShareExpired(record.expiresAt)) {
      return NextResponse.json(
        { error: "This link has expired" },
        { status: 410 },
      );
    }

    const now = new Date();
    const updated = await prisma.crewAvailabilityRequest.update({
      where: { id: record.id },
      data: {
        response: answer,
        respondedAt: now,
        responseNote: note,
        // Answering is also a view: a crew member who taps from the email
        // preview may never have triggered the page's own view write.
        firstViewedAt: record.firstViewedAt ?? now,
        lastViewedAt: now,
        // Increment in the database rather than writing back a count read a few
        // lines ago, which loses a concurrent view.
        ...(record.firstViewedAt ? {} : { viewCount: { increment: 1 } }),
      },
    });

    const nextStatus = nextBookingStatusForResponse(
      record.projectCrew.bookingStatus,
      answer,
    );
    let held = false;
    if (nextStatus) {
      // Re-assert the precondition in the WHERE clause rather than trusting the
      // status read at the top of the request. A producer cancelling or booking
      // this line in the window between that read and this write would
      // otherwise be silently overwritten by an answer already in flight, which
      // is exactly the "never undo a producer's cancel" rule the transition
      // function exists to hold. Same guarded-updateMany shape the crew deal
      // memo booking flip uses. Null is spelled out because SQL IN never
      // matches it.
      const advanced = await prisma.projectCrew.updateMany({
        where: {
          id: record.projectCrewId,
          OR: [
            { bookingStatus: null },
            { bookingStatus: { in: ["suggested"] } },
          ],
        },
        data: { bookingStatus: nextStatus },
      });
      held = advanced.count > 0;

      if (held) {
        // Keep the synced budget line in step with the roster, same as the
        // admin PATCH path does. Best effort: the answer itself is recorded.
        try {
          await syncProjectCrewToBudgetLine(record.projectCrewId);
        } catch (syncError) {
          logError(
            { route: "POST /api/avail/public/[token]/respond (budget sync)" },
            syncError,
          );
        }
      }
    }

    try {
      await logActivity({
        type: "note",
        description: `${record.name} answered "${answer}" to the availability request for ${record.role}`,
        projectId: record.projectId,
        crewMemberId: record.crewMemberId ?? undefined,
        tenantId: record.tenantId,
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/avail/public/[token]/respond (activity)" },
        activityError,
      );
    }

    return NextResponse.json({
      ok: true,
      response: updated.response,
      held,
    });
  } catch (error) {
    logError({ route: "POST /api/avail/public/[token]/respond" }, error);
    return NextResponse.json({ error: "Failed to record answer" }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const rateCheck = await rateLimitGuard(RATE_LIMITS.estimatePortalRespond);
  if (rateCheck.blocked) return rateCheck.response;

  const { token } = await params;
  const resolved = await resolveCrewAvailabilityToken(token);
  if (!resolved) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return withTenant({ tenantId: resolved.tenantId }, () =>
    POST_inner(request, resolved.requestId),
  );
}
