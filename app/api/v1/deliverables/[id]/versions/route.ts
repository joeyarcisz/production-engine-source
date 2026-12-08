import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { DEFAULT_LIMIT, LIST_ORDER, afterCursor, page } from "@/lib/api-v1/pagination";
import { deliverableVersionSelect, serializeDeliverableVersion } from "@/lib/api-v1/serialize";
import { requireDeliverableId, requireWritableDeliverable } from "@/lib/api-v1/lookups";
import { invalidParameter } from "@/lib/api-v1/errors";
import { createLinkVersion, ReviewSpaceError } from "@/lib/review-space-server";
import { logActorActivity } from "@/lib/services/common";

export const dynamic = "force-dynamic";

/** GET /api/v1/deliverables/{id}/versions: an upload's private storage address never leaves. */
export const GET = apiV1Route("listDeliverableVersions", async ({ params, query }) => {
  const parentId = await requireDeliverableId(params.id);
  const limit = query.limit ?? DEFAULT_LIMIT;
  const rows = await prisma.deliverableVersion.findMany({
    where: { deliverableId: parentId, ...afterCursor(query.cursor ?? null) },
    orderBy: LIST_ORDER,
    take: limit + 1,
    select: deliverableVersionSelect,
  });
  return page(rows, limit, serializeDeliverableVersion);
});

/**
 * POST /api/v1/deliverables/{id}/versions: a link cut as the next version,
 * through createLinkVersion, the code behind the review room's Add a link.
 */
export const POST = apiV1Route("createDeliverableVersion", async ({ params, body, token, actor }) => {
  const { id, projectId } = await requireWritableDeliverable(params.id);
  let version;
  try {
    version = await createLinkVersion({
      deliverableId: id,
      url: body.url,
      fileName: body.file_name,
      uploadedByUserId: null,
      uploadedByName: token!.tokenName,
    });
  } catch (error) {
    if (error instanceof ReviewSpaceError && error.code === "bad_link") throw invalidParameter("url", error.message);
    throw error;
  }
  await logActorActivity(actor!, {
    type: "created",
    description: `Added version ${version.versionNumber}: ${version.fileName}`,
    projectId,
    metadata: { action: "deliverable_version_created", deliverableId: id, versionId: version.id },
  });
  return serializeDeliverableVersion(await prisma.deliverableVersion.findFirstOrThrow({ where: { id: version.id }, select: deliverableVersionSelect }));
});
