import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { mediaDriveSelect, serializeMediaDrive } from "@/lib/api-v1/serialize";
import { requireProjectId } from "@/lib/api-v1/lookups";

export const dynamic = "force-dynamic";

/** GET /api/v1/projects/{id}/media-drives: never the recipient, tracker or notes. */
export const GET = apiV1Route("listProjectMediaDrives", async ({ params, query }) => {
  const parentId = await requireProjectId(params.id);
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.mediaDrive.findMany({
    where: { projectId: parentId, ...afterCursor(query.cursor ?? null) },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: mediaDriveSelect,
  });
  return page(rows, limit, serializeMediaDrive);
});
