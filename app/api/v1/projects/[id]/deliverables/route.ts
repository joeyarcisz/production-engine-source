import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { deliverableSelect, serializeDeliverable } from "@/lib/api-v1/serialize";
import { requireProjectId, requireWritableProject } from "@/lib/api-v1/lookups";
import { dateField, deliverableOut } from "@/lib/api-v1/writes";
import { createDeliverable } from "@/lib/services/deliverables";

export const dynamic = "force-dynamic";

/** GET /api/v1/projects/{id}/deliverables. */
export const GET = apiV1Route("listDeliverables", async ({ params, query }) => {
  const projectId = await requireProjectId(params.id);
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.deliverable.findMany({
    where: {
      projectId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.updated_since ? { updatedAt: { gte: query.updated_since } } : {}),
      ...afterCursor(query.cursor ?? null),
    },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: deliverableSelect,
  });
  return page(rows, limit, serializeDeliverable);
});

/** POST /api/v1/projects/{id}/deliverables: appended to the list, through the app's deliverable service. */
export const POST = apiV1Route("createDeliverable", async ({ params, body, actor }) => {
  const projectId = await requireWritableProject(params.id);
  const deliverable = await createDeliverable({
    projectId,
    actor: actor!,
    buildData: async () => ({
      title: body.title,
      ...(body.description !== undefined ? { description: body.description || null } : {}),
      ...(body.format !== undefined ? { format: body.format || null } : {}),
      ...(body.duration !== undefined ? { duration: body.duration || null } : {}),
      ...(body.platform !== undefined ? { platform: body.platform || null } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.due_date !== undefined ? { dueDate: dateField(body.due_date) } : {}),
      ...(body.external_url !== undefined ? { externalUrl: body.external_url || null } : {}),
      ...(body.client_visible !== undefined ? { clientVisible: body.client_visible } : {}),
    }),
  });
  return deliverableOut(deliverable.id);
});
