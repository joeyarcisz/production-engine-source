import { prisma } from "@/lib/prisma";

export type PreProHoldDeleteResult =
  | { outcome: "deleted" }
  | { outcome: "not_found" }
  | { outcome: "converted" };

/**
 * Deletes only an unconverted hold in the active tenant scope.
 *
 * `withTenantRoute` supplies that scope for the API route. Keeping this query
 * here makes its tenant and conversion behavior executable against a
 * disposable database without weakening the donor route's authority boundary.
 */
export async function deletePreProHold(
  id: string,
): Promise<PreProHoldDeleteResult> {
  const hold = await prisma.hold.findFirst({
    where: { id },
    select: {
      id: true,
      convertedBookingId: true,
    },
  });
  if (!hold) return { outcome: "not_found" };
  if (hold.convertedBookingId) return { outcome: "converted" };

  await prisma.hold.delete({ where: { id: hold.id } });
  return { outcome: "deleted" };
}
