import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { clientSelect, serializeClient } from "@/lib/api-v1/serialize";

export const dynamic = "force-dynamic";

/** GET /api/v1/clients. */
export const GET = apiV1Route("listClients", async ({ query }) => {
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.client.findMany({
    where: {
      ...(query.updated_since ? { updatedAt: { gte: query.updated_since } } : {}),
      ...afterCursor(query.cursor ?? null),
    },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: clientSelect,
  });
  return page(rows, limit, serializeClient);
});
