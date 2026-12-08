import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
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
      title?: string;
      description?: string | null;
      location?: string | null;
      startAt?: Date;
      endAt?: Date | null;
      allDay?: boolean;
      color?: string | null;
      projectId?: string | null;
    } = {};

    if (typeof body?.title === "string") {
      data.title = body.title.trim();
      if (!data.title) {
        return NextResponse.json(
          { error: "title is required" },
          { status: 400 },
        );
      }
    }
    if ("description" in body) {
      data.description =
        typeof body.description === "string"
          ? body.description.trim() || null
          : null;
    }
    if ("location" in body) {
      data.location =
        typeof body.location === "string" ? body.location.trim() || null : null;
    }
    if (typeof body?.startAt === "string") {
      const parsed = new Date(body.startAt);
      if (isNaN(parsed.getTime())) {
        return NextResponse.json({ error: "invalid startAt" }, { status: 400 });
      }
      data.startAt = parsed;
    }
    if ("endAt" in body) {
      if (body.endAt === null || body.endAt === "") {
        data.endAt = null;
      } else if (typeof body.endAt === "string") {
        const parsed = new Date(body.endAt);
        if (isNaN(parsed.getTime())) {
          return NextResponse.json({ error: "invalid endAt" }, { status: 400 });
        }
        data.endAt = parsed;
      }
    }
    if (typeof body?.allDay === "boolean") data.allDay = body.allDay;
    if ("color" in body)
      data.color = typeof body.color === "string" ? body.color : null;
    if ("projectId" in body) {
      data.projectId =
        typeof body.projectId === "string" && body.projectId
          ? body.projectId
          : null;
      if (data.projectId) {
        const ownershipError = await assertProjectTenant(
          data.projectId,
          auth.tenantId,
        );
        if (ownershipError) return ownershipError;
      }
    }

    const current = await prisma.calendarEvent.findFirst({
      where: { id },
      select: { startAt: true, endAt: true },
    });
    if (!current)
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    const nextStart = data.startAt ?? current.startAt;
    const nextEnd = data.endAt === undefined ? current.endAt : data.endAt;
    if (nextEnd && nextEnd < nextStart) {
      return NextResponse.json(
        { error: "endAt must not be before startAt" },
        { status: 400 },
      );
    }

    const updated = await prisma.calendarEvent.updateMany({
      where: { id, tenantId: auth.tenantId },
      data,
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const event = await prisma.calendarEvent.findFirst({
      where: { id },
      // PE seam: donor Project.title is Project.name here (module 3).
      include: { project: { select: { id: true, name: true } } },
    });
    if (!event) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({
      ...event,
      project: event.project
        ? { id: event.project.id, title: event.project.name }
        : null,
    });
  } catch (error) {
    logError({ route: "PATCH /api/production/calendar/events/[id]" }, error);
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
    const result = await prisma.calendarEvent.deleteMany({
      where: { id, tenantId: auth.tenantId },
    });
    if (result.count === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/production/calendar/events/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
