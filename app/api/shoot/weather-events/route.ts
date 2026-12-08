import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import {
  authorizeRequest,
  assertProjectTenant,
  getSessionUserFromRequest,
} from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { assertDprWritable } from "@/lib/dpr-lock";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";

const CreateSchema = z.object({
  projectId: z.string().min(1),
  dprId: z.string().optional(),
  condition: z.string().min(1),
  impact: z.string().optional(),
  callChanged: z.boolean().optional(),
  notes: z.string().optional(),
  occurredAt: adminDateInputSchema.optional(),
});

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: session from the request cookie (donor admin-token cookie dance removed).
  const session = await getSessionUserFromRequest();
  if (!session)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = CreateSchema.parse(await request.json());
    const ownershipError = await assertProjectTenant(
      body.projectId,
      session.tenantId,
    );
    if (ownershipError) return ownershipError;

    const closedError = await refuseIfProjectClosed(
      body.projectId,
      "log a weather event",
    );
    if (closedError) return closedError;

    const lockError = await assertDprWritable(
      body.dprId,
      session.tenantId,
      body.projectId,
    );
    if (lockError) return lockError;

    const event = await prisma.weatherEvent.create({
      data: {
        // tenantId set from session and re-stamped by the Prisma extension
        // as defense-in-depth.
        tenantId: session.tenantId,
        projectId: body.projectId,
        dprId: body.dprId ?? null,
        condition: body.condition,
        impact: body.impact ?? null,
        callChanged: body.callChanged ?? false,
        notes: body.notes ?? null,
        occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
      },
      include: {
        dpr: { select: { id: true, shootDate: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Logged weather event: ${body.condition}`,
        projectId: body.projectId,
        metadata: {
          action: "create_weather_event",
          weatherEventId: event.id,
          callChanged: event.callChanged,
        },
      });
    } catch (actErr) {
      logError({ route: "POST /api/shoot/weather-events (activity)" }, actErr);
    }

    return NextResponse.json(event, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/shoot/weather-events" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const dprId = url.searchParams.get("dprId") ?? undefined;
  const callChangedParam = url.searchParams.get("callChanged");
  const since = url.searchParams.get("since") ?? undefined;

  const callChangedFilter =
    callChangedParam === "true"
      ? true
      : callChangedParam === "false"
        ? false
        : undefined;

  try {
    const events = await prisma.weatherEvent.findMany({
      where: {
        ...(projectId ? { projectId } : { project: { deletedAt: null } }),
        ...(dprId ? { dprId } : {}),
        ...(callChangedFilter !== undefined
          ? { callChanged: callChangedFilter }
          : {}),
        ...(since ? { occurredAt: { gte: new Date(since) } } : {}),
      },
      include: {
        dpr: { select: { id: true, shootDate: true } },
      },
      orderBy: { occurredAt: "desc" },
      take: 200,
    });
    return NextResponse.json(events);
  } catch (error) {
    logError({ route: "GET /api/shoot/weather-events" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
