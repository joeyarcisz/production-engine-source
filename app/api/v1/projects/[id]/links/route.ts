import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { externalLinkSelect, serializeExternalLink } from "@/lib/api-v1/serialize";
import { requireProjectId } from "@/lib/api-v1/lookups";
import { createExternalLink } from "@/lib/services/external-links";
import { requireFound } from "@/lib/api-v1/writes";

export const dynamic = "force-dynamic";

/** GET /api/v1/projects/{id}/links: the project's external links. */
export const GET = apiV1Route("listProjectLinks", async ({ params, query }) => {
  const parentId = await requireProjectId(params.id);
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.externalLink.findMany({
    where: { projectId: parentId, ...afterCursor(query.cursor ?? null) },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: externalLinkSelect,
  });
  return page(rows, limit, serializeExternalLink);
});

/**
 * POST /api/v1/projects/{id}/links: point the project, or one of its
 * deliverables, at an asset in your system. One link per provider and
 * external_id on a project.
 */
export const POST = apiV1Route("createProjectLink", async ({ params, body, actor }) => {
  // The deliverable must be on this project (FR-020). The service checks it
  // again, after the project itself.
  const deliverableId = body.deliverable_id ?? null;
  if (deliverableId) {
    requireFound(
      await prisma.deliverable.findFirst({ where: { id: deliverableId, projectId: params.id }, select: { id: true } }),
      "deliverable",
      "deliverable_id",
      "on this project",
    );
  }
  const link = await createExternalLink({
    projectId: params.id,
    actor: actor!,
    fields: {
      provider: body.provider,
      externalId: body.external_id,
      url: body.url,
      label: body.label || null,
      metadata: body.metadata ?? null,
      deliverableId,
    },
  });
  return serializeExternalLink(await prisma.externalLink.findFirstOrThrow({ where: { id: link.id }, select: externalLinkSelect }));
});
