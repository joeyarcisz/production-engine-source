import { prisma } from "@/lib/prisma";
import { apiV1Route } from "@/lib/api-v1/route";
import { notFound } from "@/lib/api-v1/errors";
import { deliverableSelect, serializeDeliverable, versionKind } from "@/lib/api-v1/serialize";
import { timestamp } from "@/lib/api-v1/dates";
import { requireWritableDeliverable } from "@/lib/api-v1/lookups";
import { dateField, deliverableOut } from "@/lib/api-v1/writes";
import { updateDeliverable } from "@/lib/services/deliverables";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/deliverables/{id}: the deliverable, its latest version, and how
 * many client-visible top-level notes on that version are unresolved.
 */
export const GET = apiV1Route("getDeliverable", async ({ params }) => {
  const deliverable = await prisma.deliverable.findFirst({
    where: { id: params.id, project: { deletedAt: null } },
    select: deliverableSelect,
  });
  if (!deliverable) throw notFound("deliverable");
  const latest = await prisma.deliverableVersion.findFirst({
    where: { deliverableId: deliverable.id },
    orderBy: { versionNumber: "desc" },
    select: { id: true, versionNumber: true, contentType: true, fileName: true, decision: true, createdAt: true },
  });
  const openNotes = latest
    ? await prisma.reviewNote.count({
        where: { deliverableVersionId: latest.id, internal: false, parentId: null, resolvedAt: null },
      })
    : 0;
  return {
    ...serializeDeliverable(deliverable),
    latest_version: latest
      ? {
          id: latest.id,
          version_number: latest.versionNumber,
          kind: versionKind(latest.contentType),
          file_name: latest.fileName,
          decision: latest.decision,
          created_at: timestamp(latest.createdAt),
        }
      : null,
    open_note_count: openNotes,
  };
});

/**
 * PATCH /api/v1/deliverables/{id}: the fields sent, through the app's
 * deliverable service. A status is stored as sent, as in the app.
 */
export const PATCH = apiV1Route("updateDeliverable", async ({ params, body, actor }) => {
  const { id, projectId } = await requireWritableDeliverable(params.id);
  await updateDeliverable({
    projectId,
    deliverableId: id,
    actor: actor!,
    buildData: () => ({
      ...(body.title !== undefined ? { title: body.title } : {}),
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
  return deliverableOut(id);
});
