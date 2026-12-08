/**
 * Project writes, shared by the app (app/api/production/projects) and the
 * REST API (app/api/v1/projects). Spec FR-011, FR-012.
 *
 * Each caller maps its own request body onto the columns and keeps its own
 * response shape. What lives here is everything a write must do whichever
 * door it came through: the tenant check on a linked contact or client, the
 * contact entry paths, the Unassigned client, the plan's project limit, the
 * board, the phase guidance, the activity row and the webhooks (project_created
 * on a create, project_updated on an update, never both for one write).
 *
 * Runs inside the caller's tenant scope, through the tenant-scoped client.
 */
import type { Prisma, Project, ProjectPhase } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { assertRelationTenant } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { ensureUnassignedClient } from "@/lib/crm";
import { enqueueWebhookEventSafely, projectCreatedEvent } from "@/lib/webhooks";
import { resolveProjectContactId } from "@/lib/project-contact-entry";
import { assertActiveProjectAvailable, assertProjectMayGoLive } from "@/lib/billing/capacity";
import { canAdvancePhase } from "@/lib/project-phase-gate";
import { isPrismaSchemaUnavailableError } from "@/lib/production-intelligence/schema-errors";
import { ServiceError, actorMetadata, type WriteActor } from "@/lib/services/common";
import { emitProjectUpdated } from "@/lib/api-v1/webhook-payloads";

export const directorPersonSelect = {
  id: true,
  displayName: true,
  primaryEmail: true,
  phoneMobile: true,
  _count: {
    select: {
      contacts: { where: { deletedAt: null } },
      crewMembers: { where: { deletedAt: null } },
      castMembers: { where: { deletedAt: null } },
      talent: { where: { deletedAt: null } },
      vendorContacts: { where: { deletedAt: null } },
    },
  },
} satisfies Prisma.PersonSelect;

/** The project columns a create may set. The caller has already trimmed and mapped them. */
export type ProjectCreateFields = { name: string } & Partial<
  Pick<
    Prisma.ProjectUncheckedCreateInput,
    | "clientName"
    | "status"
    | "phase"
    | "projectType"
    | "description"
    | "startDate"
    | "endDate"
    | "budgetLowCents"
    | "budgetHighCents"
    | "notes"
    | "director"
    | "producer"
    | "poNumber"
    | "deliverableNotes"
    | "shootLocation"
    | "agency"
  >
>;

export type ProjectContactEntry = {
  contactId?: string | null;
  contactPersonId?: string | null;
  newContact?: { name: string; company: string | null; email: string | null; phone: string | null } | null;
};

export async function createProject(input: {
  tenantId: string;
  fields: ProjectCreateFields;
  contact: ProjectContactEntry;
  /** A client in this workspace. Omitted: the workspace's Unassigned client, as the app does. */
  clientId?: string;
  actor?: WriteActor;
  source: "new_project" | "api";
}): Promise<Project> {
  const { tenantId, fields, contact, actor } = input;

  // A client-supplied contactId is a RELATION FK: the Prisma extension
  // stamps tenantId but never validates FKs inside `data`, so without this
  // the project would attach to another tenant's contact and leak its name,
  // email, phone, and billing address back through the GET include.
  const deniedContact = await assertRelationTenant(prisma.contact, contact.contactId);
  if (deniedContact) throw new ServiceError("not_found", 404, "Not found", "contact_id");

  // The producer may also have picked a Person with no Contact projection,
  // or typed a contact that is not in the system at all. Both resolve to one
  // Contact id here, tenant-checked the same way.
  const { contactId: resolvedContactId, createdContact } = await resolveProjectContactId(prisma, {
    tenantId,
    contactId: contact.contactId,
    contactPersonId: contact.contactPersonId,
    newContact: contact.newContact ?? null,
  });

  // Every project carries a client: the one named, or the Unassigned client.
  let clientId: string;
  if (input.clientId) {
    const client = await prisma.client.findFirst({ where: { id: input.clientId }, select: { id: true } });
    if (!client) throw new ServiceError("not_found", 404, "Not found", "client_id");
    clientId = client.id;
  } else {
    clientId = (await ensureUnassignedClient()).id;
  }

  await assertActiveProjectAvailable(tenantId);
  const project = await prisma.project.create({
    data: {
      ...fields,
      tenantId,
      clientId,
      contactId: resolvedContactId,
      boards: {
        create: { tenantId: requireTenant().tenantId, title: fields.name },
      },
    },
  });

  if (createdContact) {
    try {
      await logActivity({
        type: "created",
        description:
          createdContact.kind === "new_person"
            ? `Person created: ${createdContact.name} (Client projection)`
            : `Client role added: ${createdContact.name}`,
        contactId: createdContact.id,
        tenantId,
        metadata: {
          action: "project_contact_created",
          personId: createdContact.personId,
          source: "new-project",
          ...actorMetadata(actor),
        },
      });
    } catch (activityError) {
      logError({ route: "createProject (contact activity)" }, activityError);
    }
  }

  try {
    await logActivity({
      type: "created",
      description: `Created project "${project.name}"`,
      projectId: project.id,
      metadata: actorMetadata(actor),
    });
  } catch (activityError) {
    logError({ route: "createProject (activity)" }, activityError);
  }

  await enqueueWebhookEventSafely(
    "project_created",
    projectCreatedEvent({ projectId: project.id, name: project.name, clientName: project.clientName, source: input.source }),
  );

  return project;
}

type PhaseGate = Awaited<ReturnType<typeof canAdvancePhase>>;

export type UpdatedProject = Prisma.ProjectGetPayload<{ include: { directorPerson: { select: typeof directorPersonSelect } } }>;

export async function updateProject(input: {
  projectId: string;
  /**
   * The columns to write, built by the caller once the project is known to
   * exist (the app looks up a linked director person here). May throw a
   * ServiceError to refuse the write.
   */
  buildData: (existing: Project) => Promise<Record<string, unknown>>;
  /** Risks the producer acknowledged with a phase move, kept on the activity row. */
  acknowledgedRisks?: unknown[];
  actor?: WriteActor;
}): Promise<{ project: UpdatedProject; phaseGate: PhaseGate | null }> {
  const id = input.projectId;
  const actor = input.actor;

  // findFirst (not findUnique) so the tenant extension scopes by tenantId.
  // An update refuses an archived project: producers un-archive first if
  // they need to change it.
  const existing = await prisma.project.findFirst({ where: { id: input.projectId, deletedAt: null } });
  if (!existing) throw new ServiceError("not_found", 404, "Not found");

  const data = await input.buildData(existing);
  const nextPhase = data.phase as ProjectPhase | undefined;
  const phaseChange = nextPhase !== undefined && nextPhase !== existing.phase ? { from: existing.phase, to: nextPhase } : null;

  // Surface phase guidance without stopping the write. Project phase
  // movement is intentionally momentum-first; generic missing metadata
  // must never lock a producer out of moving work forward.
  let phaseGate: PhaseGate | null = null;
  if (phaseChange) {
    try {
      phaseGate = await canAdvancePhase(id, phaseChange.to);
    } catch (error) {
      if (isPrismaSchemaUnavailableError(error)) {
        phaseGate = null;
      } else {
        throw error;
      }
    }
  }

  // Relation FKs in the built columns, validated in the caller's tenant
  // before they reach the write (the scoping extension never validates FKs
  // there). Callers check them too; this keeps a new caller honest.
  const nextContactId = typeof data.contactId === "string" ? data.contactId : null;
  const deniedContact = await assertRelationTenant(prisma.contact, nextContactId);
  if (deniedContact) throw new ServiceError("not_found", 404, "Not found", "contact_id");
  const nextClientId = typeof data.clientId === "string" ? data.clientId : null;
  const deniedClient = await assertRelationTenant(prisma.client, nextClientId);
  if (deniedClient) throw new ServiceError("not_found", 404, "Not found", "client_id");

  // project_updated is queued in the same transaction, so the change and its
  // webhook commit or roll back together.
  const project = await prisma.$transaction(async (tx) => {
    // Reopening a closed job makes it live again, so it spends a slot the
    // way creating one does. A PlanLimitError rolls the write back.
    if (typeof data.status === "string") {
      await assertProjectMayGoLive(requireTenant().tenantId, existing, { status: data.status }, tx);
    }
    const updated = await tx.project.update({
      where: { id },
      data: data as Prisma.ProjectUncheckedUpdateInput,
      include: {
        directorPerson: { select: directorPersonSelect },
      },
    });
    await emitProjectUpdated(tx, id);
    return updated;
  });

  try {
    await logActivity({
      type: "updated",
      description: phaseChange ? `Phase moved: ${phaseChange.from} to ${phaseChange.to}` : "Updated project",
      projectId: id,
      metadata: phaseChange
        ? ({
            action: "phase_change",
            from: phaseChange.from,
            to: phaseChange.to,
            advisoryOnly: true,
            acknowledgedRisks: input.acknowledgedRisks ?? [],
            guidanceItems: (phaseGate?.blockers ?? []).map((b) => ({
              kind: b.kind,
              id: b.id,
              reason: b.reason,
              severity: b.severity,
            })),
            phaseGate: phaseGate?.phaseGate ?? null,
            ...actorMetadata(actor),
          } as unknown as Prisma.InputJsonValue)
        : actorMetadata(actor),
    });
  } catch (activityError) {
    logError({ route: "updateProject (activity)" }, activityError);
  }

  return { project, phaseGate };
}
