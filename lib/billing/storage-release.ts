/**
 * Give a deleted upload's storage back to its workspace
 * (lib/billing/usage-caps.ts reserved it).
 *
 * A route deletes the file's row and its bytes first, then calls
 * releaseUploadStorage with the row's stored URL. Three checks decide whether
 * anything comes back, so a workspace can never get room it did not pay for:
 *
 *  1. Only a reservation this workspace recorded for that exact pathname is
 *     released (StorageReservation). A file stored before the ledger existed,
 *     or one another workspace uploaded, gives nothing back.
 *  2. Only once the private store says the bytes are gone. A stored URL can
 *     come from the request in some routes, so a delete that reached some other
 *     host, or failed, must not free room for bytes still held here.
 *  3. Only once: the ledger row is deleted in the same transaction as the
 *     counter is lowered, so two deletes of one file release it one time.
 *
 * It never throws. By the time it runs the file is gone, so a failure here is
 * logged and leaves the counter high, which costs the workspace room, never the
 * owner money, and never turns a finished delete into an error.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logWarn } from "@/lib/logger";
import { privateBlobExists } from "@/lib/private-blob";
import { storedUploadPathname } from "@/lib/private-blob-paths";
import { kibFor } from "@/lib/billing/usage-caps";

// Kept here too, where the release helpers first exported it.
export { storedUploadPathname };

export type StorageReleaseResult = "released" | "not-reserved" | "still-stored" | "already-released" | "failed";

type CounterClient = Pick<typeof prisma, "tenant">;

/** Lower the count by `kib`, stopping at zero rather than going negative. */
async function lowerCount(client: CounterClient, tenantId: string, kib: number): Promise<void> {
  const lowered = await client.tenant.updateMany({
    where: { id: tenantId, storageKibUsed: { gte: kib } },
    data: { storageKibUsed: { decrement: kib } },
  });
  // A count below the amount (carried over from before the ledger) goes to zero.
  if (lowered.count === 0) {
    await client.tenant.updateMany({
      where: { id: tenantId, storageKibUsed: { lt: kib } },
      data: { storageKibUsed: 0 },
    });
  }
}

export async function releaseUploadStorage(
  tenantId: string,
  storedUrl: string | null | undefined,
  deps: { blobExists?: (pathname: string) => Promise<boolean> } = {},
): Promise<StorageReleaseResult> {
  const pathname = storedUploadPathname(storedUrl);
  if (!pathname) return "not-reserved";
  try {
    return await withTenant({ tenantId }, async () => {
      const reservation = await prisma.storageReservation.findFirst({
        where: { tenantId, pathname },
        select: { id: true, kib: true },
      });
      if (!reservation) return "not-reserved";
      if (await (deps.blobExists ?? privateBlobExists)(pathname)) return "still-stored";
      return prisma.$transaction(async (tx) => {
        const removed = await tx.storageReservation.deleteMany({ where: { id: reservation.id, tenantId } });
        // Another delete of the same file released it first.
        if (removed.count !== 1) return "already-released" as const;
        await lowerCount(tx, tenantId, reservation.kib);
        return "released" as const;
      });
    });
  } catch (error) {
    logWarn(
      { route: "storage-release", pathname, error: error instanceof Error ? error.message : String(error) },
      "Could not give a deleted upload's storage back; the workspace's count stays high",
    );
    return "failed";
  }
}

/**
 * Give back what one request reserved for a file the server wrote itself
 * (reserveStoredBytes in lib/billing/usage-caps.ts), when that same request
 * then deleted the file. Only that request knows the two match, so only it
 * calls this, right after its own delete succeeded. Never throws.
 */
export async function releaseStoredBytes(tenantId: string, bytes: number): Promise<void> {
  if (bytes <= 0) return;
  try {
    await lowerCount(prisma, tenantId, kibFor(bytes));
  } catch (error) {
    logWarn(
      { route: "storage-release", error: error instanceof Error ? error.message : String(error) },
      "Could not give a removed file's storage back; the workspace's count stays high",
    );
  }
}
