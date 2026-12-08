import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const body = await request.json();

    const data: {
      name?: string;
      url?: string;
      color?: string | null;
      enabled?: boolean;
    } = {};
    if (typeof body?.name === "string") {
      data.name = body.name.trim();
      if (!data.name) {
        return NextResponse.json(
          { error: "name is required" },
          { status: 400 },
        );
      }
    }
    if (typeof body?.url === "string") data.url = body.url.trim();
    if (typeof body?.color === "string" || body?.color === null)
      data.color = body.color;
    if (typeof body?.enabled === "boolean") data.enabled = body.enabled;
    if (data.url && !/^(https?|webcal):\/\//i.test(data.url)) {
      return NextResponse.json(
        { error: "url must start with http://, https://, or webcal://" },
        { status: 400 },
      );
    }

    const feed = await prisma.calendarFeed.updateMany({
      where: { id, tenantId: auth.tenantId },
      data,
    });
    if (feed.count === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const updated = await prisma.calendarFeed.findFirst({ where: { id } });
    return NextResponse.json(updated);
  } catch (error) {
    logError({ route: "PATCH /api/production/calendar/feeds/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const result = await prisma.calendarFeed.deleteMany({
      where: { id, tenantId: auth.tenantId },
    });
    if (result.count === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/calendar/feeds/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
