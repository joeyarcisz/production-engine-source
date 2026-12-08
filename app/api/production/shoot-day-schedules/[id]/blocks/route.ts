import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const blockInclude = {
  location: true,
  shot: {
    select: {
      id: true,
      shotNumber: true,
      size: true,
      movement: true,
      lens: true,
      description: true,
    },
  },
};

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    const blocks = await prisma.scheduleBlock.findMany({
      where: { shootDayScheduleId: id },
      orderBy: [{ sortOrder: "asc" }, { startTime: "asc" }],
      include: blockInclude,
    });

    return NextResponse.json(blocks);
  } catch (error) {
    logError(
      { route: "GET /api/production/shoot-day-schedules/[id]/blocks" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    if (!body.blockType || typeof body.blockType !== "string") {
      return NextResponse.json(
        { error: "blockType is required" },
        { status: 400 },
      );
    }
    if (!body.startTime || typeof body.startTime !== "string") {
      return NextResponse.json(
        { error: "startTime is required" },
        { status: 400 },
      );
    }
    if (!body.endTime || typeof body.endTime !== "string") {
      return NextResponse.json(
        { error: "endTime is required" },
        { status: 400 },
      );
    }
    if (!body.title || typeof body.title !== "string") {
      return NextResponse.json({ error: "title is required" }, { status: 400 });
    }

    // PE seam: scoped parent lookup supplies the explicit tenantId stamp.
    const schedule = await prisma.shootDaySchedule.findFirst({
      where: { id },
      select: { id: true, tenantId: true, projectId: true },
    });
    if (!schedule) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(schedule.projectId, "add a schedule block");
    if (closedError) return closedError;

    const locationId =
      typeof body.locationId === "string" && body.locationId.trim()
        ? body.locationId.trim()
        : null;
    if (
      locationId &&
      !(await prisma.projectLocation.findFirst({
        where: { projectId: schedule.projectId, locationId },
        select: { id: true },
      }))
    ) {
      return NextResponse.json(
        { error: "Location must be linked to this project" },
        { status: 409 },
      );
    }

    // Auto-increment sortOrder if not provided
    let sortOrder = body.sortOrder;
    if (sortOrder === undefined || sortOrder === null) {
      const last = await prisma.scheduleBlock.findFirst({
        where: { shootDayScheduleId: id },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      sortOrder = last ? last.sortOrder + 1 : 0;
    }

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach `data:` (the scoping extension never validates FKs there).
    const deniedShot = await assertRelationTenant(prisma.shot, body.shotId);
    if (deniedShot) return deniedShot;

    const block = await prisma.scheduleBlock.create({
      data: {
        tenantId: schedule.tenantId,
        shootDayScheduleId: id,
        blockType: body.blockType,
        track: body.track || "PRODUCTION",
        startTime: body.startTime,
        endTime: body.endTime,
        title: body.title.trim(),
        description: body.description?.trim() || null,
        sortOrder,
        shotId: body.shotId || null,
        locationId,
      },
      include: blockInclude,
    });

    return NextResponse.json(block, { status: 201 });
  } catch (error) {
    logError(
      { route: "POST /api/production/shoot-day-schedules/[id]/blocks" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    if (!body.reorder || !Array.isArray(body.reorder)) {
      return NextResponse.json(
        { error: "reorder array is required" },
        { status: 400 },
      );
    }

    const schedule = await prisma.shootDaySchedule.findFirst({
      where: { id },
      select: { projectId: true },
    });
    if (!schedule) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(schedule.projectId, "reorder schedule blocks");
    if (closedError) return closedError;

    const updates = body.reorder as Array<{ id: string; sortOrder: number }>;

    // PE seam: the by-id updates below are NOT auto-scoped; verify every
    // block id resolves inside this tenant and schedule before mutating any.
    const owned = await prisma.scheduleBlock.findMany({
      where: { id: { in: updates.map((u) => u.id) }, shootDayScheduleId: id },
      select: { id: true },
    });
    if (owned.length !== updates.length) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    await prisma.$transaction(
      updates.map(({ id: blockId, sortOrder }) =>
        prisma.scheduleBlock.update({
          where: { id: blockId, shootDayScheduleId: id },
          data: { sortOrder },
        }),
      ),
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    logError(
      { route: "PATCH /api/production/shoot-day-schedules/[id]/blocks" },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const PATCH = withTenantRoute(PATCH_inner);
