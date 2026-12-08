/**
 * Run-of-Day auto-build. Phase 2 PR J.
 *
 * POST /api/production/callsheets/[id]/run-of-day
 *   Generates a sensible default sequence of schedule blocks from the call
 *   sheet's anchor times and writes them to the linked ShootDaySchedule.
 *
 *   Returns 400 if the call sheet has no linked ShootDaySchedule (must link
 *   a schedule day first) or 409 if blocks already exist (caller must clear
 *   them in the editor before auto-building, so we never overwrite live work).
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { buildRunOfDayTemplate } from "@/lib/run-of-day-template";

async function POST_inner(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;

  try {
    const callSheet = await prisma.callSheet.findFirst({
      where: { id },
      include: {
        shootDaySchedule: {
          include: { _count: { select: { blocks: true } } },
        },
      },
    });
    if (!callSheet) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const schedule = callSheet.shootDaySchedule;
    if (!schedule) {
      return NextResponse.json(
        { ok: false, reason: "no_schedule", message: "Link this call sheet to a schedule day before auto-building." },
        { status: 400 },
      );
    }
    if (schedule._count.blocks > 0) {
      return NextResponse.json(
        {
          ok: false,
          reason: "blocks_exist",
          message: `Run of Day already has ${schedule._count.blocks} block${schedule._count.blocks === 1 ? "" : "s"}. Clear them in the editor before auto-building.`,
        },
        { status: 409 },
      );
    }

    // Count shots on the project to label AM/PM blocks.
    const shotCount = await prisma.shot.count({
      where: { shotList: { projectId: callSheet.projectId } },
    });

    const template = buildRunOfDayTemplate({
      callTime: callSheet.callTime,
      lunchTime: callSheet.lunchTime,
      wrapTime: callSheet.wrapTime,
      shotCount,
    });
    if (!template) {
      return NextResponse.json(
        { ok: false, reason: "bad_input", message: "Call time must be in HH:MM format before auto-building." },
        { status: 400 },
      );
    }

    await prisma.scheduleBlock.createMany({
      data: template.map((b) => ({
        tenantId: requireTenant().tenantId,
        shootDayScheduleId: schedule.id,
        blockType: b.blockType,
        track: "PRODUCTION" as const,
        startTime: b.startTime,
        endTime: b.endTime,
        title: b.title,
        description: b.description ?? undefined,
        sortOrder: b.sortOrder,
      })),
    });

    return NextResponse.json({ ok: true, created: template.length });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/run-of-day" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
