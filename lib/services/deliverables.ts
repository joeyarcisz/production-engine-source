/**
 * Deliverable writes, shared by the app
 * (app/api/production/projects/[id]/deliverables) and the REST API
 * (app/api/v1). Spec FR-011, FR-012.
 *
 * The app's behavior is the contract, pinned by
 * tests/platform/api-v1/parity-deliverables.test.ts: a create lands at the end
 * of the list on a live project, an update refuses a closed job with the same
 * 409 as every closed-job write, a status is stored as sent (the version
 * rollup runs where versions are written, not here), and only an API write
 * logs an activity row. Both doors queue the same webhooks in the write's own
 * transaction: deliverable_created on a create, and deliverable_status_changed
 * on an update only when the status really moves.
 *
 * Runs inside the caller's tenant scope, through the tenant-scoped client.
 */
import type { Deliverable, Prisma, Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { ServiceError, logActorActivity, type WriteActor } from "@/lib/services/common";
import { emitDeliverableCreated, emitDeliverableStatusChanged } from "@/lib/api-v1/webhook-payloads";

/** The deliverable columns a create or update may set. The caller has already trimmed and mapped them. */
export type DeliverableFields = Partial<
  Pick<
    Prisma.DeliverableUncheckedCreateInput,
    | "title"
    | "description"
    | "format"
    | "duration"
    | "platform"
    | "status"
    | "deliverySpecs"
    | "dueDate"
    | "deliveredAt"
    | "notes"
    | "externalUrl"
    | "clientVisible"
    | "sortOrder"
  >
>;

export async function createDeliverable(input: {
  projectId: string;
  /**
   * The columns to write, built once the project is known to be live. May
   * throw a ServiceError to refuse the write. `sortOrder` null or absent
   * appends to the end of the project's list.
   */
  buildData: (project: Project) => Promise<DeliverableFields & { title: string }>;
  actor?: WriteActor;
}): Promise<Deliverable> {
  const project = await prisma.project.findFirst({
    where: { id: input.projectId, deletedAt: null },
  });
  if (!project) throw new ServiceError("not_found", 404, "Project not found");

  const data = await input.buildData(project);

  // Auto-assign sortOrder if not provided
  let sortOrder = data.sortOrder;
  if (sortOrder === undefined || sortOrder === null) {
    const maxSort = await prisma.deliverable.findFirst({
      where: { projectId: project.id },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    sortOrder = (maxSort?.sortOrder ?? -1) + 1;
  }

  const deliverable = await prisma.$transaction(async (tx) => {
    const created = await tx.deliverable.create({
      data: {
        ...data,
        tenantId: project.tenantId,
        projectId: project.id,
        sortOrder,
      },
    });
    await emitDeliverableCreated(tx, created.id);
    return created;
  });

  await logActorActivity(input.actor, {
    type: "created",
    description: `Added deliverable "${deliverable.title}"`,
    projectId: project.id,
    metadata: { action: "deliverable_created", deliverableId: deliverable.id },
  });

  return deliverable;
}

export async function updateDeliverable(input: {
  projectId: string;
  deliverableId: string;
  /** The columns to write, built once the deliverable is found and its job is open. */
  buildData: () => DeliverableFields;
  actor?: WriteActor;
}): Promise<Deliverable> {
  const { projectId, deliverableId } = input;

  const existing = await prisma.deliverable.findFirst({
    where: { id: deliverableId, projectId },
  });
  if (!existing) throw new ServiceError("not_found", 404, "Not found");

  const closedRefusal = await refuseIfProjectClosed(projectId, "edit a deliverable");
  if (closedRefusal) {
    const { error } = (await closedRefusal.json()) as { error: string };
    throw new ServiceError(closedRefusal.status === 404 ? "not_found" : "project_closed", closedRefusal.status, error);
  }

  const data = input.buildData();
  const deliverable = await prisma.$transaction(async (tx) => {
    const updated = await tx.deliverable.update({
      where: { id: deliverableId },
      data: data as Prisma.DeliverableUncheckedUpdateInput,
    });
    await emitDeliverableStatusChanged(tx, deliverableId, existing.status, updated.status);
    return updated;
  });

  await logActorActivity(input.actor, {
    type: "updated",
    description:
      existing.status !== deliverable.status
        ? `Deliverable "${deliverable.title}" moved: ${existing.status} to ${deliverable.status}`
        : `Updated deliverable "${deliverable.title}"`,
    projectId,
    metadata: {
      action: existing.status !== deliverable.status ? "deliverable_status_change" : "deliverable_updated",
      deliverableId,
      fields: Object.keys(data),
    },
  });

  return deliverable;
}
