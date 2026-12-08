/**
 * Parent lookups for /api/v1 routes. Each runs inside the token's tenant
 * scope, so another workspace's id is simply not found, and each refuses a
 * record whose project is deleted: a deleted project and everything under it
 * answers 404 everywhere (the deleted-project leak class).
 */
import { prisma } from "@/lib/prisma";
import { notFound, projectClosed } from "@/lib/api-v1/errors";
import { isClosedProject } from "@/lib/project-phase";

/** A live project's id, or 404. */
export async function requireProjectId(id: string): Promise<string> {
  const project = await prisma.project.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!project) throw notFound("project");
  return project.id;
}

/** A deliverable on a live project, or 404. */
export async function requireDeliverableId(id: string): Promise<string> {
  const deliverable = await prisma.deliverable.findFirst({
    where: { id, project: { deletedAt: null } },
    select: { id: true },
  });
  if (!deliverable) throw notFound("deliverable");
  return deliverable.id;
}

/** A version of a deliverable on a live project, or 404. */
export async function requireVersionId(id: string): Promise<string> {
  const version = await prisma.deliverableVersion.findFirst({
    where: { id, deliverable: { project: { deletedAt: null } } },
    select: { id: true },
  });
  if (!version) throw notFound("version");
  return version.id;
}

/*
 * Write-side lookups. A project closed through Wrap is still a real job, so a
 * write to it answers 409 project_closed, the same refusal the app gives
 * (refuseIfProjectClosed). A project moved to Deleted, and everything under
 * it, stays a 404.
 */

type ProjectState = { id: string; deletedAt: Date | null; phase: string | null };

function assertOpen(project: ProjectState | null, what: string): void {
  if (!project) throw notFound(what);
  if (isClosedProject(project)) throw projectClosed();
  if (project.deletedAt) throw notFound(what);
}

const projectState = { select: { id: true, deletedAt: true, phase: true } } as const;

/** A project that can be written to: live, or 409 when closed, or 404. */
export async function requireWritableProject(id: string): Promise<string> {
  const project = await prisma.project.findFirst({ where: { id }, ...projectState });
  assertOpen(project, "project");
  return project!.id;
}

/** A deliverable whose project can be written to. */
export async function requireWritableDeliverable(id: string): Promise<{ id: string; projectId: string }> {
  const deliverable = await prisma.deliverable.findFirst({ where: { id }, select: { id: true, projectId: true, project: projectState } });
  assertOpen(deliverable?.project ?? null, "deliverable");
  return { id: deliverable!.id, projectId: deliverable!.projectId };
}

/** A version whose project can be written to. */
export async function requireWritableVersion(id: string): Promise<{ id: string; deliverableId: string; projectId: string; durationMs: number | null }> {
  const version = await prisma.deliverableVersion.findFirst({
    where: { id },
    select: { id: true, deliverableId: true, durationMs: true, deliverable: { select: { projectId: true, project: projectState } } },
  });
  assertOpen(version?.deliverable.project ?? null, "version");
  return { id: version!.id, deliverableId: version!.deliverableId, projectId: version!.deliverable.projectId, durationMs: version!.durationMs };
}
