import type { Prisma } from "@prisma/client";

/**
 * Which quotes the Sourcing page reads.
 *
 * With no project, it is the workspace's whole sourcing picture: a quote with
 * no project, or one whose project is live. Producers price options before a
 * job is booked, so the unattached ones count.
 *
 * With a project, it is that job's quotes only. A project's Budget tab links
 * here with `?project=<id>` so "this job's sourcing" is the Sourcing page
 * itself, filtered, and not a second screen inside the project.
 */
export function sourcingQuoteWhere(
  projectId: string | null,
): Prisma.VendorQuoteWhereInput {
  if (projectId) return { projectId, project: { deletedAt: null } };
  return { OR: [{ projectId: null }, { project: { deletedAt: null } }] };
}

/**
 * The Sourcing page's address, scoped to one project and/or one vendor when
 * given.
 */
export function sourcingHref(
  projectId?: string | null,
  vendorId?: string | null,
): string {
  let href = projectId
    ? `/app/vendors/quotes?project=${encodeURIComponent(projectId)}`
    : "/app/vendors/quotes";
  if (vendorId) {
    href += `${href.includes("?") ? "&" : "?"}vendor=${encodeURIComponent(vendorId)}`;
  }
  return href;
}
