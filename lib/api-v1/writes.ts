/**
 * Shared pieces of the /api/v1 write routes: the 404 for a referenced id that
 * is not in this workspace (FR-020), and the reads that turn a written row
 * back into its v1 shape. Every write itself goes through lib/services or
 * lib/review-space-server, the same code the app runs (FR-012).
 */
import { prisma } from "@/lib/prisma";
import { ApiV1Error } from "@/lib/api-v1/errors";
import { deliverableSelect, projectSelect, serializeDeliverable, serializeProject } from "@/lib/api-v1/serialize";
import { normalizeAdminDateInput } from "@/lib/admin-date-input";

/**
 * The row a write refers to, or a 404 naming the field that referenced it
 * (FR-020). Each route runs its own scoped `findFirst` in the same file as
 * the write, so the tenancy gate (scripts/check-tenancy.mjs, H5) can see the
 * pre-flight next to the relation id it launders.
 */
export function requireFound<T>(row: T | null, what: string, param: string, where = "in this workspace"): T {
  if (!row) throw new ApiV1Error("not_found", "not_found", 404, `No ${what} with that ${param} ${where}.`, param);
  return row;
}

/** A date-only field from the body, as the app stores it (UTC midnight). */
export function dateField(value: string | null | undefined): Date | null | undefined {
  return value === undefined ? undefined : normalizeAdminDateInput(value);
}

export async function projectOut(id: string) {
  return serializeProject(await prisma.project.findFirstOrThrow({ where: { id }, select: projectSelect }));
}

export async function deliverableOut(id: string) {
  return serializeDeliverable(await prisma.deliverable.findFirstOrThrow({ where: { id }, select: deliverableSelect }));
}
