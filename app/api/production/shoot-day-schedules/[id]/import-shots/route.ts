import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const newH = Math.floor(total / 60) % 24;
  const newM = total % 60;
  return `${String(newH).padStart(2, "0")}:${String(newM).padStart(2, "0")}`;
}

/** Normalize "07:00 AM" / "7:00 AM" / "07:00" to "07:00" */
function normalizeTime(raw: string): string {
  const ampm = raw.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = parseInt(ampm[2], 10);
    const period = ampm[3].toUpperCase();
    if (period === "AM" && h === 12) h = 0;
    if (period === "PM" && h !== 12) h += 12;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  // Already HH:MM
  const plain = raw.match(/(\d{1,2}):(\d{2})/);
  if (plain) {
    return `${String(parseInt(plain[1], 10)).padStart(2, "0")}:${plain[2]}`;
  }
  return raw;
}

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;

    // Load the schedule with its scheduleDay
    const schedule = await prisma.shootDaySchedule.findFirst({
      where: { id },
      include: {
        scheduleDay: {
          select: { id: true, startTime: true },
        },
      },
    });

    if (!schedule) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Find shot lists linked to this schedule's scheduleDay
    const shotLists = await prisma.shotList.findMany({
      where: { scheduleDayId: schedule.scheduleDayId },
      include: {
        shots: {
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            shotNumber: true,
            size: true,
            description: true,
            estimatedDuration: true,
          },
        },
      },
    });

    const allShots = shotLists.flatMap((sl) => sl.shots);

    if (allShots.length === 0) {
      return NextResponse.json({ imported: 0, blocksCreated: 0 }, { status: 201 });
    }

    // Determine starting sort order (after any existing blocks)
    const lastBlock = await prisma.scheduleBlock.findFirst({
      where: { shootDayScheduleId: id },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    let sortOrder = lastBlock ? lastBlock.sortOrder + 1 : 0;

    // Running clock
    let clock = normalizeTime(schedule.scheduleDay.startTime);

    const blocksToCreate: Parameters<typeof prisma.scheduleBlock.create>[0]["data"][] = [];

    for (let i = 0; i < allShots.length; i++) {
      const shot = allShots[i];
      const duration = shot.estimatedDuration ?? 30;
      const shotStart = clock;
      const shotEnd = addMinutes(clock, duration);

      blocksToCreate.push({
        // PE seam: explicit tenantId on typed creates.
        tenantId: schedule.tenantId,
        shootDayScheduleId: id,
        blockType: "SHOT",
        track: "PRODUCTION",
        startTime: shotStart,
        endTime: shotEnd,
        title: `Shot ${shot.shotNumber}${shot.size ? ` (${shot.size})` : ""}`,
        description: shot.description || null,
        sortOrder,
        shotId: shot.id,
      });

      sortOrder++;
      clock = shotEnd;

      // Insert SETUP_RESET between shots (not after the last one)
      if (i < allShots.length - 1) {
        const resetStart = clock;
        const resetEnd = addMinutes(clock, 15);

        blocksToCreate.push({
          tenantId: schedule.tenantId,
          shootDayScheduleId: id,
          blockType: "SETUP_RESET",
          track: "PRODUCTION",
          startTime: resetStart,
          endTime: resetEnd,
          title: "Setup / Reset",
          description: null,
          sortOrder,
        });

        sortOrder++;
        clock = resetEnd;
      }
    }

    await prisma.$transaction(
      blocksToCreate.map((data) => prisma.scheduleBlock.create({ data }))
    );

    return NextResponse.json(
      { imported: allShots.length, blocksCreated: blocksToCreate.length },
      { status: 201 }
    );
  } catch (error) {
    logError({ route: "POST /api/production/shoot-day-schedules/[id]/import-shots" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
