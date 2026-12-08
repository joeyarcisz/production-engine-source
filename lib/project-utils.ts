import { prisma } from "./prisma";
import type { Prisma } from "@prisma/client";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "./project-phase";

/**
 * Project lookups that should NOT see soft-deleted (archived) rows.
 *
 * Hard-delete is banned in this codebase: the project DELETE endpoint
 * sets `status: "archived"` instead. Any route that surfaces a project
 * to a producer or client must filter archived out by default, otherwise
 * stale data leaks into chat, invoicing, the book, schedules, etc.
 *
 * The one exception is the admin projects LIST page, which loads all
 * statuses and filters client-side via status pills. That route should
 * keep using `prisma.project.findMany` directly.
 *
 * Use these helpers anywhere you'd write
 *   `prisma.project.findFirst({ where: { id } })`
 * or
 *   `prisma.project.findFirst({ where: { id } })`
 * on a route that should hide archived rows.
 */

/**
 * Find an active (non-archived) project by id, with optional select/include.
 * Returns null when no row exists OR when the row is archived.
 */
export async function getActiveProject<T extends Prisma.ProjectFindFirstArgs>(
  id: string,
  options?: T,
): Promise<Prisma.ProjectGetPayload<T> | null> {
  const { where: requestedWhere, ...rest } =
    (options ?? {}) as Prisma.ProjectFindFirstArgs;

  return prisma.project.findFirst({
    ...rest,
    where: {
      AND: [{ id, deletedAt: null }, requestedWhere ?? {}],
    },
  } as Prisma.ProjectFindFirstArgs) as Promise<
    Prisma.ProjectGetPayload<T> | null
  >;
}

/**
 * Find a project a producer may still READ: an open one, or one finished
 * through Wrap's Close project. Same shape as `getActiveProject`, so a page
 * swaps the name and keeps its select/include.
 *
 * Closing stamps `deletedAt` so a finished job leaves the active lists, and
 * `getActiveProject` reads that as gone. The records are all still there, and
 * the Book is where a producer looks up what was shot. So a read page loads
 * through here and renders a closed job without its edit controls; the write
 * routes keep refusing it (`refuseIfProjectClosed`, or `getActiveProject`
 * behind them). A project moved to Deleted still returns null.
 */
export async function getReadableProject<T extends Prisma.ProjectFindFirstArgs>(
  id: string,
  options?: T,
): Promise<Prisma.ProjectGetPayload<T> | null> {
  const { where: requestedWhere, ...rest } =
    (options ?? {}) as Prisma.ProjectFindFirstArgs;

  return prisma.project.findFirst({
    ...rest,
    where: {
      AND: [{ id }, OPEN_OR_CLOSED_PROJECT_WHERE, requestedWhere ?? {}],
    },
  } as Prisma.ProjectFindFirstArgs) as Promise<
    Prisma.ProjectGetPayload<T> | null
  >;
}

export async function getActiveProjectOrThrow<T extends Prisma.ProjectFindFirstArgs>(
  id: string,
  options?: T,
): Promise<Prisma.ProjectGetPayload<T>> {
  const project = await getActiveProject(id, options);
  if (!project) {
    throw new Error(`Project ${id} not found`);
  }
  return project;
}
