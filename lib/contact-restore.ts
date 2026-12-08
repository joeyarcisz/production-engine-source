import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export type RestoreContactResult =
  | { status: "not_found" }
  | { status: "not_deleted" }
  | { status: "restored"; contactId: string; name: string };

/**
 * Restores one soft-deleted contact inside the ambient tenant scope.
 *
 * The scoped client makes a foreign-tenant id indistinguishable from a
 * missing id. updateMany keeps a concurrent second restore from reporting a
 * second success after the row has already become active.
 */
export async function restoreContact(
  id: string,
): Promise<RestoreContactResult> {
  const existing = await prisma.contact.findFirst({
    where: { id },
    select: { id: true, name: true, deletedAt: true },
  });

  if (!existing) return { status: "not_found" };
  if (!existing.deletedAt) return { status: "not_deleted" };

  const restored = await prisma.contact.updateMany({
    where: { id, deletedAt: { not: null } },
    data: { deletedAt: null },
  });
  if (restored.count !== 1) return { status: "not_deleted" };

  try {
    await logActivity({
      type: "updated",
      description: `Restored contact: ${existing.name}`,
      contactId: existing.id,
      metadata: { action: "restore" },
    });
  } catch (activityError) {
    logError(
      { route: "POST /api/people/contacts/[id]/restore (activity)" },
      activityError,
    );
  }

  return {
    status: "restored",
    contactId: existing.id,
    name: existing.name,
  };
}
