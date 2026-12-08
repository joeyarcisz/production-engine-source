import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { serializeShootDay, shootDaySelect } from "@/lib/api-v1/serialize";
import { requireProjectId } from "@/lib/api-v1/lookups";

export const dynamic = "force-dynamic";

/** GET /api/v1/projects/{id}/shoot-days: dates in the workspace time zone. */
export const GET = apiV1Route("listShootDays", async ({ params, query, timeZone }) => {
  const projectId = await requireProjectId(params.id);
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.scheduleDay.findMany({
    where: {
      projectId,
      ...(query.updated_since ? { updatedAt: { gte: query.updated_since } } : {}),
      ...afterCursor(query.cursor ?? null),
    },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: shootDaySelect,
  });
  return page(rows, limit, (row) => serializeShootDay(row, timeZone));
});
