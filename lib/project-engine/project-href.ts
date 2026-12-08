/**
 * Canonical Project Engine -> production project destinations.
 *
 * One place decides where promotion and "open project" actions land, so the
 * server (the promote route) and every client link agree and never assemble a
 * raw URL that drifts. The bare project URL redirects to the Production Book;
 * these helpers deliberately avoid that so a handoff never dumps a producer
 * onto the client-facing binder (the post-promotion landing rule, P1).
 *
 * Pure string builders, framework-agnostic, so they are unit-testable and safe
 * to call on both the server and the client.
 */

/**
 * Where a freshly promoted (or "open project") action should land: the
 * production command / overview surface. `?tab=overview` bypasses the
 * bare-URL -> /book redirect, so the producer lands on their workbench, not
 * the Production Book. When a dedicated Project Setup checklist exists (P1),
 * repoint this one function and every caller follows.
 */
export function projectCommandHref(projectId: string): string {
  // Module 3 wave 2B: the donor production workbench is live; land on its
  // Overview tab (the ?tab= bypasses the future bare-URL -> /book redirect).
  return `/app/production/projects/${projectId}?tab=overview`;
}

/**
 * Where a closed job opens: its Production Book, which renders it read-only.
 * The command surface above loads through getActiveProject and 404s a closed
 * job, so a link to one uses this instead.
 */
export function projectBookHref(projectId: string): string {
  return `/app/production/projects/${projectId}/book`;
}

/** The project's budget surface (estimate "Open project budget" lands here). */
export function projectBudgetHref(projectId: string): string {
  return `/app/production/projects/${projectId}?tab=budget`;
}

/**
 * A linked production project is routable only when it exists and is not
 * soft-deleted. The production route filters `deletedAt: null` and 404s
 * otherwise, so any forward link must check this first. Closed projects also
 * carry `deletedAt`, so this single check covers deleted and closed alike.
 */
export function isProjectRoutable(
  project: { deletedAt: Date | string | null } | null | undefined,
): boolean {
  return Boolean(project && project.deletedAt === null);
}
