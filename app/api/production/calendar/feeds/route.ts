import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function GET_inner() {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const feeds = await prisma.calendarFeed.findMany({
      where: { tenantId: auth.tenantId },
      orderBy: { createdAt: "asc" },
    });
    return NextResponse.json(feeds);
  } catch (error) {
    logError({ route: "GET /api/production/calendar/feeds" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    const color = typeof body?.color === "string" ? body.color.trim() : null;

    if (!name || !url) {
      return NextResponse.json(
        { error: "name and url are required" },
        { status: 400 },
      );
    }

    if (!/^(https?|webcal):\/\//i.test(url)) {
      return NextResponse.json(
        { error: "url must start with http://, https://, or webcal://" },
        { status: 400 },
      );
    }

    const feed = await prisma.calendarFeed.create({
      data: {
        tenantId: auth.tenantId,
        name,
        url,
        color: color || null,
      },
    });
    return NextResponse.json(feed, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/calendar/feeds" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
