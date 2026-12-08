import { NextResponse } from "next/server";
import type { ProjectPhase, ProjectStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { isClosedProject } from "./project-phase";

/**
 * Project loader for the wrap read paths.
 *
 * Closing a project writes `deletedAt` on purpose. That write is list-hiding:
 * it keeps finished projects out of every default active list. It was never
 * meant to be read-authorization.
 *
 * `getActiveProject()` in lib/project-utils conflates the two, so a wrap page
 * built on it calls `notFound()` the instant the producer presses Close,
 * throwing them out of the packet they just produced. Wrap is the one subtree
 * that has to survive its own terminal action: the packet, the closeouts, the
 * learning capture and the archive record are the artifacts OF closing, and a
 * late vendor invoice can arrive after wrap.
 *
 * So wrap pages load the project here instead, and gate on `deletedAt` to
 * decide whether to render actions, not whether to render at all.
 *
 * The same holds past wrap. A closed job's records are all still there, and
 * the Production Book is where a producer looks up what was shot, so its read
 * pages load through `getReadableProject()` in lib/project-utils and render the
 * job read-only. That loader, unlike this one, still returns null for a project
 * moved to Deleted. Their client controls ask the shell's `useProjectClosed()`
 * and hide, and their create forms render `ClosedProjectNotice` instead.
 *
 * Writes are where it is enforced. A write route refuses a closed project with
 * `refuseIfProjectClosed` below, or by loading it through `getActiveProject()`,
 * which reads a closed job as gone. Lists keep `deletedAt: null` and keep
 * hiding the row.
 *
 * One seam against the donor: this schema's project title column is `name`,
 * aliased to `title` here so donor-shaped call sites read unchanged. `phase` is
 * nullable here (rows predate the lifecycle column) where the donor's is not.
 */
export interface WrapProject {
  id: string;
  title: string;
  status: ProjectStatus;
  phase: ProjectPhase | null;
  deletedAt: Date | null;
  closedAt: Date | null;
}

/**
 * Load a project for a wrap page, closed or not. Returns null only when no row
 * exists. `findFirst` (not `findUnique`) so the tenant extension scopes the
 * query: `findUnique` would hand a foreign tenant's project to anyone who
 * guessed the id.
 */
export async function getWrapProject(id: string): Promise<WrapProject | null> {
  const project = await prisma.project.findFirst({
    where: { id },
    select: {
      id: true,
      name: true,
      status: true,
      phase: true,
      deletedAt: true,
      closedAt: true,
    },
  });
  if (!project) return null;
  return {
    id: project.id,
    title: project.name,
    status: project.status,
    phase: project.phase,
    deletedAt: project.deletedAt,
    closedAt: project.closedAt,
  };
}

/**
 * True when a closed project should render without its write controls. Pages
 * use this to decide what to show; `refuseIfProjectClosed` below is what
 * actually stops a write. Reopening the project returns both.
 */
export function isWrapReadOnly(project: { deletedAt: Date | null }): boolean {
  // Truthiness, not `!== null`. Only an actual timestamp means closed. The
  // strict form also called an absent field closed, which turned every caller
  // that had not selected the column into a refusal.
  return Boolean(project.deletedAt);
}

/**
 * Route-side form of `isWrapReadOnly`. Hiding a button is a UI choice; this is
 * what actually stops the write, so a closed project cannot be mutated by a
 * direct request that never rendered a page.
 *
 * Returns a 409 to refuse and null to proceed. `action` completes the sentence
 * "Reopen the project to ...", so pass a verb phrase.
 *
 * Deliberately NOT applied to the project close and reopen endpoints: reopen is
 * the way back out, and close has its own already-closed check.
 */
export async function refuseIfProjectClosed(
  projectId: string,
  action: string,
): Promise<NextResponse | null> {
  const project = await prisma.project.findFirst({
    where: { id: projectId },
    select: { deletedAt: true },
  });
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  if (!isWrapReadOnly(project)) return null;
  return closedProjectRefusal(action);
}

/**
 * `refuseIfProjectClosed` for a write to a Bids brief, which a closed job's
 * Scope page opens. A brief with no job, or an open one, writes as before. One
 * whose job was closed is that job's record and refuses the same 409. One whose
 * job was moved to Deleted writes as before too, because promote re-links it
 * (app/api/scope-engine/briefs/[id]/promote), so the check is
 * `isClosedProject`, not `isWrapReadOnly`.
 *
 * Returns null for a brief that does not exist, so each route keeps its own
 * not-found answer.
 */
export async function refuseIfBriefProjectClosed(
  briefId: string,
  action: string,
): Promise<NextResponse | null> {
  const brief = await prisma.brief.findFirst({
    where: { id: briefId },
    select: { project: { select: { deletedAt: true, phase: true } } },
  });
  if (!brief?.project || !isClosedProject(brief.project)) return null;
  return closedProjectRefusal(action);
}

/**
 * `refuseIfProjectClosed` keyed by a record's own `projectId`, for a record
 * that can exist without a job. No job writes as before, and so does a job that
 * is not found, so the caller keeps its own not-found answer for the record.
 *
 * `outlivesDeletedJob` is for a bid (a brief or an estimate): only a job closed
 * through Wrap refuses it, as in `refuseIfBriefProjectClosed`. Without it, a
 * job moved to Deleted refuses too, as in `refuseIfProjectClosed`.
 */
export async function refuseIfLinkedProjectClosed(
  projectId: string | null,
  action: string,
  { outlivesDeletedJob = false }: { outlivesDeletedJob?: boolean } = {},
): Promise<NextResponse | null> {
  if (!projectId) return null;
  const project = await prisma.project.findFirst({
    where: { id: projectId },
    select: { deletedAt: true, phase: true },
  });
  if (!project) return null;
  const closed = outlivesDeletedJob
    ? isClosedProject(project)
    : isWrapReadOnly(project);
  return closed ? closedProjectRefusal(action) : null;
}

function closedProjectRefusal(action: string): NextResponse {
  return NextResponse.json(
    { error: `Project is closed. Reopen it to ${action}.` },
    { status: 409 },
  );
}
