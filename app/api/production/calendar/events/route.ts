import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import {
  calendarOverlapFilter,
  parseCalendarRange,
} from "@/lib/calendar-range";

interface ExternalCalendarEvent {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  feed: { id: string; name: string; color: string | null };
}

// CLONE-NOTE (calendar): the donor merges the tenant's connected Google
// Calendar (MCP federation, lib/mcp-server-call) into the feed-event list
// here. PE has no MCP layer yet, so the connected-calendar lookup is a
// no-op returning no events; ICS feeds (CalendarFeedEvent) still flow.
async function listConnectedGoogleCalendarEvents(
  _tenantId: string,
  _startDate: string | null,
  _endDate: string | null,
): Promise<ExternalCalendarEvent[]> {
  return [];
}

async function GET_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const projectId = searchParams.get("projectId");
    let range;
    try {
      range = parseCalendarRange(startDate, endDate);
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error ? error.message : "Invalid calendar range",
        },
        { status: 400 },
      );
    }

    const where: {
      tenantId: string;
      projectId?: string;
      AND?: Record<string, unknown>[];
    } = { tenantId: auth.tenantId };
    if (projectId) where.projectId = projectId;
    Object.assign(where, calendarOverlapFilter(range));

    const eventsRaw = await prisma.calendarEvent.findMany({
      where,
      // PE seam: donor Project.title is Project.name here (module 3).
      include: { project: { select: { id: true, name: true } } },
      orderBy: { startAt: "asc" },
    });
    const events = eventsRaw.map(({ project, ...rest }) => ({
      ...rest,
      project: project ? { id: project.id, title: project.name } : null,
    }));

    // Also pull feed events overlapping the range so the client only
    // makes one trip per fetch cycle.
    const feedWhere: {
      tenantId: string;
      AND?: Record<string, unknown>[];
      feed: { enabled: boolean };
    } = { tenantId: auth.tenantId, feed: { enabled: true } };
    Object.assign(feedWhere, calendarOverlapFilter(range));
    const feedEvents = await prisma.calendarFeedEvent.findMany({
      where: feedWhere,
      include: { feed: { select: { id: true, name: true, color: true } } },
      orderBy: { startAt: "asc" },
    });

    const googleCalendarEvents = await listConnectedGoogleCalendarEvents(
      auth.tenantId,
      startDate,
      endDate,
    );

    return NextResponse.json({
      events,
      feedEvents: [...feedEvents, ...googleCalendarEvents],
    });
  } catch (error) {
    logError({ route: "GET /api/production/calendar/events" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const startAtStr = typeof body?.startAt === "string" ? body.startAt : "";

    if (!title || !startAtStr) {
      return NextResponse.json(
        { error: "title and startAt are required" },
        { status: 400 },
      );
    }
    const startAt = new Date(startAtStr);
    if (isNaN(startAt.getTime())) {
      return NextResponse.json({ error: "invalid startAt" }, { status: 400 });
    }

    let endAt: Date | null = null;
    if (typeof body?.endAt === "string" && body.endAt) {
      const parsed = new Date(body.endAt);
      if (isNaN(parsed.getTime())) {
        return NextResponse.json({ error: "invalid endAt" }, { status: 400 });
      }
      endAt = parsed;
    }
    if (endAt && endAt < startAt) {
      return NextResponse.json(
        { error: "endAt must not be before startAt" },
        { status: 400 },
      );
    }

    // When the event is linked to a project, verify that project belongs to
    // the caller's tenant before stamping it. CalendarEvent itself is tenant-
    // scoped (tenantId is set from session), but a trusted body.projectId
    // could otherwise point at another tenant's project.
    const linkedProjectId =
      typeof body?.projectId === "string" && body.projectId
        ? body.projectId
        : null;
    if (linkedProjectId) {
      const ownershipError = await assertProjectTenant(
        linkedProjectId,
        auth.tenantId,
      );
      if (ownershipError) return ownershipError;
    }

    const event = await prisma.calendarEvent.create({
      data: {
        tenantId: auth.tenantId,
        title,
        description:
          typeof body?.description === "string"
            ? body.description.trim() || null
            : null,
        location:
          typeof body?.location === "string"
            ? body.location.trim() || null
            : null,
        startAt,
        endAt,
        allDay: body?.allDay === true,
        color: typeof body?.color === "string" ? body.color : null,
        projectId: linkedProjectId,
      },
      // PE seam: donor Project.title is Project.name here (module 3).
      include: { project: { select: { id: true, name: true } } },
    });
    return NextResponse.json(
      {
        ...event,
        project: event.project
          ? { id: event.project.id, title: event.project.name }
          : null,
      },
      { status: 201 },
    );
  } catch (error) {
    logError({ route: "POST /api/production/calendar/events" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
