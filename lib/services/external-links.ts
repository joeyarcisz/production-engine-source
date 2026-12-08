/**
 * External link writes (spec US2, FR-015, FR-020). A link points a project,
 * or one of its deliverables, at an asset in another system: a Shade drive, a
 * Frame.io project.
 *
 *  - The deliverable, when there is one, must be on the same project.
 *  - One link per (project, provider, external_id): a second is refused with
 *    link_exists naming the first.
 *  - metadata passes lib/external-link-metadata.ts: a small JSON object with
 *    no credentials and no money.
 *  - A link made through the API records the credential that made it, and
 *    only that credential can change or delete it. A link made in the app is
 *    read-only to every token.
 *  - A closed job refuses every write; a deleted one is not found.
 *
 * Runs inside the caller's tenant scope, through the tenant-scoped client, so
 * another workspace's project, deliverable or link is simply not found.
 */
import { Prisma, type ExternalLink } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { isClosedProject } from "@/lib/project-phase";
import { linkMetadataProblem } from "@/lib/external-link-metadata";
import { ServiceError, logActorActivity, type WriteActor } from "@/lib/services/common";

export type ExternalLinkFields = {
  provider: string;
  externalId: string;
  url: string;
  label?: string | null;
  metadata?: Record<string, unknown> | null;
  deliverableId?: string | null;
};

export type ExternalLinkChanges = {
  url?: string;
  label?: string | null;
  metadata?: Record<string, unknown> | null;
  deliverableId?: string | null;
};

const projectState = { select: { id: true, deletedAt: true, phase: true } } as const;

function assertProjectOpen(project: { deletedAt: Date | null; phase: string | null } | null, what: string): void {
  if (!project) throw new ServiceError("not_found", 404, `No ${what} with that id in this workspace.`);
  if (isClosedProject(project)) throw new ServiceError("project_closed", 409, "This project is closed.");
  if (project.deletedAt) throw new ServiceError("not_found", 404, `No ${what} with that id in this workspace.`);
}

async function assertDeliverableOnProject(deliverableId: string | null | undefined, projectId: string): Promise<void> {
  if (!deliverableId) return;
  const deliverable = await prisma.deliverable.findFirst({ where: { id: deliverableId, projectId }, select: { id: true } });
  if (!deliverable) {
    throw new ServiceError("not_found", 404, "No deliverable with that deliverable_id on this project.", "deliverable_id");
  }
}

function assertMetadata(metadata: unknown): void {
  const problem = linkMetadataProblem(metadata);
  if (problem) throw new ServiceError("invalid", 422, problem, "metadata");
}

function linkName(link: { label: string | null; provider: string; externalId: string }): string {
  return link.label ?? `${link.provider} ${link.externalId}`;
}

function jsonOrNull(value: Record<string, unknown> | null | undefined): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (value === undefined) return undefined;
  // Prisma needs its DbNull sentinel to store SQL NULL in a Json column.
  return value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue);
}

async function existingLink(projectId: string, provider: string, externalId: string) {
  return prisma.externalLink.findFirst({ where: { projectId, provider, externalId }, select: { id: true } });
}

function linkExists(id: string): ServiceError {
  return new ServiceError(
    "link_exists",
    409,
    `This project already has a link with that provider and external_id: ${id}. Update that link instead.`,
    "external_id",
  );
}

export async function createExternalLink(input: { projectId: string; fields: ExternalLinkFields; actor?: WriteActor }): Promise<ExternalLink> {
  const { fields, actor } = input;
  const project = await prisma.project.findFirst({ where: { id: input.projectId }, ...projectState });
  assertProjectOpen(project, "project");
  const projectId = project!.id;

  await assertDeliverableOnProject(fields.deliverableId, projectId);
  assertMetadata(fields.metadata);

  const duplicate = await existingLink(projectId, fields.provider, fields.externalId);
  if (duplicate) throw linkExists(duplicate.id);

  let link: ExternalLink;
  try {
    link = await prisma.externalLink.create({
      data: {
        tenantId: requireTenant().tenantId,
        projectId,
        deliverableId: fields.deliverableId ?? null,
        provider: fields.provider,
        externalId: fields.externalId,
        url: fields.url,
        label: fields.label ?? null,
        metadata: jsonOrNull(fields.metadata ?? null),
        createdVia: actor?.via ?? "app",
        createdByCredentialId: actor?.credentialId ?? null,
      },
    });
  } catch (error) {
    // A concurrent create of the same link won the unique index.
    if ((error as { code?: string } | null)?.code === "P2002") {
      const winner = await existingLink(projectId, fields.provider, fields.externalId);
      if (winner) throw linkExists(winner.id);
    }
    throw error;
  }

  await logActorActivity(actor, {
    type: "created",
    description: `Linked ${link.provider}: ${linkName(link)}`,
    projectId,
    metadata: { action: "external_link_created", externalLinkId: link.id, provider: link.provider },
  });
  return link;
}

/** The link, if the actor may change it: its project open, and made by this credential. */
async function ownedLink(linkId: string, actor: WriteActor | undefined) {
  const link = await prisma.externalLink.findFirst({ where: { id: linkId }, include: { project: projectState } });
  assertProjectOpen(link?.project ?? null, "link");
  if (actor && link!.createdByCredentialId !== actor.credentialId) {
    throw new ServiceError(
      "not_link_owner",
      403,
      "Only the token that created this link can change or delete it. Links made in the app, or by another token, are read-only to this one.",
    );
  }
  return link!;
}

export async function updateExternalLink(input: { linkId: string; changes: ExternalLinkChanges; actor?: WriteActor }): Promise<ExternalLink> {
  const { changes, actor } = input;
  const existing = await ownedLink(input.linkId, actor);
  await assertDeliverableOnProject(changes.deliverableId, existing.projectId);
  if (changes.metadata !== undefined) assertMetadata(changes.metadata);

  const link = await prisma.externalLink.update({
    where: { id: existing.id },
    data: {
      ...(changes.url !== undefined ? { url: changes.url } : {}),
      ...(changes.label !== undefined ? { label: changes.label } : {}),
      ...(changes.metadata !== undefined ? { metadata: jsonOrNull(changes.metadata) } : {}),
      ...(changes.deliverableId !== undefined ? { deliverableId: changes.deliverableId } : {}),
    },
  });

  await logActorActivity(actor, {
    type: "updated",
    description: `Updated ${link.provider} link: ${linkName(link)}`,
    projectId: link.projectId,
    metadata: { action: "external_link_updated", externalLinkId: link.id, fields: Object.keys(changes) },
  });
  return link;
}

export async function deleteExternalLink(input: { linkId: string; actor?: WriteActor }): Promise<{ id: string }> {
  const existing = await ownedLink(input.linkId, input.actor);
  await prisma.externalLink.delete({ where: { id: existing.id } });
  await logActorActivity(input.actor, {
    type: "updated",
    description: `Removed ${existing.provider} link: ${linkName(existing)}`,
    projectId: existing.projectId,
    metadata: { action: "external_link_deleted", externalLinkId: existing.id, provider: existing.provider },
  });
  return { id: existing.id };
}
