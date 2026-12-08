import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { refreshCalendarFeed } from "@/lib/calendar-feed-sync";

// The sync logic (fetch, parse, replace-and-insert) lives in
// lib/calendar-feed-sync.ts, shared with the auto-refresh cron
// (app/api/cron/calendar-feeds/route.ts). This route is just the auth guard
// and the outcome-to-response mapping.
async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const outcome = await refreshCalendarFeed(id);

    if (outcome.kind === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (outcome.kind === "fetch_failed") {
      return NextResponse.json(
        {
          error:
            "Feed refresh failed. See the feed's last sync error for details.",
        },
        { status: 502 },
      );
    }
    return NextResponse.json({ feed: outcome.feed, imported: outcome.imported });
  } catch (error) {
    logError(
      { route: "POST /api/production/calendar/feeds/[id]/refresh" },
      error,
    );
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
