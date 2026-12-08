import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { contactSelect, serializeContact } from "@/lib/api-v1/serialize";

export const dynamic = "force-dynamic";

/** GET /api/v1/contacts: never a deleted contact. */
export const GET = apiV1Route("listContacts", async ({ query }) => {
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.contact.findMany({
    where: {
      deletedAt: null,
      ...(query.updated_since ? { updatedAt: { gte: query.updated_since } } : {}),
      ...afterCursor(query.cursor ?? null),
    },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: contactSelect,
  });
  return page(rows, limit, serializeContact);
});
