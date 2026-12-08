import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { notFound } from "@/lib/api-v1/errors";
import { serializeShootDay, shootDaySelect } from "@/lib/api-v1/serialize";

export const dynamic = "force-dynamic";

const CREW_CALL_CAP = 200;

/**
 * GET /api/v1/shoot-days/{id}. The crew calls on the day's call sheet need
 * crew:read as well; without it they are withheld (null), not refused.
 */
export const GET = apiV1Route("getShootDay", async ({ params, timeZone, hasScope }) => {
  const day = await prisma.scheduleDay.findFirst({
    where: { id: params.id, project: { deletedAt: null } },
    select: shootDaySelect,
  });
  if (!day) throw notFound("shoot day");
  let crewCalls: { name: string; role: string; call_time: string }[] | null = null;
  if (hasScope("crew:read")) {
    const calls = day.callSheet
      ? await prisma.crewCall.findMany({
          where: { callSheetId: day.callSheet.id },
          orderBy: [{ callTime: "asc" }, { name: "asc" }, { id: "asc" }],
          take: CREW_CALL_CAP,
          select: { name: true, role: true, callTime: true },
        })
      : [];
    crewCalls = calls.map((call) => ({ name: call.name, role: call.role, call_time: call.callTime }));
  }
  return { ...serializeShootDay(day, timeZone), crew_calls: crewCalls };
});
