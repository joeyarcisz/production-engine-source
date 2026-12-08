/**
 * The signed-in member's own calendar subscription link.
 *
 * GET reads it (null until the member asks for one). POST creates it, or with
 * `{ reset: true }` rotates the token so every copy of the old link stops
 * working on the calendar app's next poll. One link per member: the row is
 * keyed on the session's user, never on anything in the request body.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import type { CalendarSubscription } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { FEED_PATH, subscriptionLinks } from "@/lib/calendar-subscription";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { buildShareUrl } from "@/lib/share-tokens";
import { generatePublicToken } from "@/lib/tokens";

function present(row: CalendarSubscription, request: Request) {
  return {
    ...subscriptionLinks(buildShareUrl(FEED_PATH, `${row.token}.ics`, request)),
    lastFetchedAt: row.lastFetchedAt,
    createdAt: row.createdAt,
  };
}

async function GET_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const row = await prisma.calendarSubscription.findFirst({
      where: { userId: auth.id },
    });
    return NextResponse.json({ subscription: row ? present(row, request) : null });
  } catch (error) {
    logError({ route: "GET /api/production/calendar/subscription" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json().catch(() => ({}));
    const reset = body?.reset === true;

    const existing = await prisma.calendarSubscription.findFirst({
      where: { userId: auth.id },
    });
    if (existing && !reset) {
      return NextResponse.json({ subscription: present(existing, request) });
    }
    if (existing) {
      const rotated = await prisma.calendarSubscription.update({
        where: { id: existing.id },
        // A new link has never been fetched; the old stamp belonged to the
        // link that just stopped working.
        data: { token: generatePublicToken(), lastFetchedAt: null },
      });
      return NextResponse.json({ subscription: present(rotated, request) });
    }
    let created: CalendarSubscription;
    try {
      created = await prisma.calendarSubscription.create({
        data: {
          tenantId: auth.tenantId,
          userId: auth.id,
          token: generatePublicToken(),
        },
      });
    } catch (error) {
      // A double click raced us to the one-per-member row: hand back theirs.
      const winner =
        (error as { code?: string })?.code === "P2002"
          ? await prisma.calendarSubscription.findFirst({ where: { userId: auth.id } })
          : null;
      if (!winner) throw error;
      return NextResponse.json({ subscription: present(winner, request) });
    }
    return NextResponse.json(
      { subscription: present(created, request) },
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/production/calendar/subscription" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
