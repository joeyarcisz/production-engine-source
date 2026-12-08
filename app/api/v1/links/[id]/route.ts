import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { externalLinkSelect, serializeExternalLink } from "@/lib/api-v1/serialize";
import { deleteExternalLink, updateExternalLink } from "@/lib/services/external-links";
import { requireFound } from "@/lib/api-v1/writes";

export const dynamic = "force-dynamic";

/** PATCH /api/v1/links/{id}: only the token that created the link can change it. */
export const PATCH = apiV1Route("updateLink", async ({ params, body, actor }) => {
  // A new deliverable must be on the link's project (FR-020). A missing link
  // is left to the service, which answers 404 for it.
  const deliverableId = body.deliverable_id;
  if (deliverableId) {
    const current = await prisma.externalLink.findFirst({ where: { id: params.id }, select: { projectId: true } });
    if (current) {
      requireFound(
        await prisma.deliverable.findFirst({ where: { id: deliverableId, projectId: current.projectId }, select: { id: true } }),
        "deliverable",
        "deliverable_id",
        "on this project",
      );
    }
  }
  const link = await updateExternalLink({
    linkId: params.id,
    actor: actor!,
    changes: {
      ...(body.url !== undefined ? { url: body.url } : {}),
      ...(body.label !== undefined ? { label: body.label || null } : {}),
      ...(body.metadata !== undefined ? { metadata: body.metadata } : {}),
      ...(deliverableId !== undefined ? { deliverableId } : {}),
    },
  });
  return serializeExternalLink(await prisma.externalLink.findFirstOrThrow({ where: { id: link.id }, select: externalLinkSelect }));
});

/** DELETE /api/v1/links/{id}: only the token that created the link can delete it. */
export const DELETE = apiV1Route("deleteLink", async ({ params, actor }) => {
  const { id } = await deleteExternalLink({ linkId: params.id, actor: actor! });
  return { id, deleted: true as const };
});
