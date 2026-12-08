/**
 * The private calendar feed: GET /api/calendar/feed/<token>.ics
 *
 * Polled by Apple Calendar, Google Calendar and Outlook with no session, so
 * the token is the whole credential. Same order as every public token route:
 * rate limit, shape check, resolve the tenant from the row, then do all real
 * reads inside that tenant's scope (lib/calendar-subscription.ts).
 *
 * Every miss is the same bare 404: an unknown token, a reset one, and a member
 * who has left the workspace must look identical to whoever is guessing.
 */
import { NextResponse } from "next/server";
import { buildShareUrl } from "@/lib/share-tokens";
import {
  buildSubscriptionIcs,
  loadSubscriptionFeed,
} from "@/lib/calendar-subscription";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { resolveCalendarSubscriptionToken } from "@/lib/public-tokens";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { withTenant } from "@/lib/tenant-context";

/**
 * Stamp lastFetchedAt at most this often. The stamp only answers "is my phone
 * actually pulling this?", and a write on every poll from every device would
 * be pure load.
 */
const FETCH_STAMP_INTERVAL_MS = 5 * 60 * 1000;

function notFound() {
  return new NextResponse("Not found", { status: 404 });
}

async function GET_inner(
  request: Request,
  subscriptionId: string,
  userId: string,
) {
  const now = new Date();
  const feed = await loadSubscriptionFeed(userId, now);
  if (!feed) return notFound();

  const ics = buildSubscriptionIcs({
    ...feed,
    now,
    projectUrl: (projectId) =>
      buildShareUrl("/app/production/projects", projectId, request),
  });

  try {
    await prisma.calendarSubscription.updateMany({
      where: {
        id: subscriptionId,
        OR: [
          { lastFetchedAt: null },
          { lastFetchedAt: { lt: new Date(now.getTime() - FETCH_STAMP_INTERVAL_MS) } },
        ],
      },
      data: { lastFetchedAt: now },
    });
  } catch (error) {
    // The stamp is a courtesy. A read-only workspace, or a lost race, must
    // never cost the member their schedule.
    logError({ route: "GET /api/calendar/feed/[token]", step: "stamp" }, error);
  }

  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="production-engine.ics"',
      "Cache-Control": "private, no-cache",
    },
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const rateCheck = await rateLimitGuard(RATE_LIMITS.calendarFeed);
  if (rateCheck.blocked) return rateCheck.response;

  const { token: raw } = await params;
  // The link ends in .ics because some calendar apps key on the extension.
  const token = raw.toLowerCase().endsWith(".ics") ? raw.slice(0, -4) : raw;

  try {
    const resolved = await resolveCalendarSubscriptionToken(token);
    if (!resolved) return notFound();
    return await withTenant({ tenantId: resolved.tenantId }, () =>
      GET_inner(request, resolved.subscriptionId, resolved.userId),
    );
  } catch (error) {
    logError({ route: "GET /api/calendar/feed/[token]" }, error);
    return new NextResponse("Calendar unavailable", { status: 500 });
  }
}
