/**
 * Which workspace a file in the private store belongs to.
 *
 * Every workspace shares one private store (lib/private-blob.ts), and its
 * pathnames carry no workspace id (lib/private-blob-paths.ts). What ties a
 * stored file to a workspace is the reservation its upload recorded before it
 * was signed (StorageReservation, written by lib/billing/usage-caps.ts). So a
 * workspace may save a stored file's URL on its own rows, or delete that file
 * from the store, only while it holds that reservation.
 *
 * Without this, a stored URL copied out of another workspace (a linked upload
 * is readable by whoever has the link) could be attached to a row here and then
 * deleted, which would delete the other workspace's file, or attached and then
 * read back through a route that streams the row's URL with the store's own
 * credentials.
 *
 * Three callers use it:
 *  - routes that save a URL from a request body: checkStoredUrl;
 *  - routes that delete a stored file: deleteOwnedUpload, before the row goes;
 *  - the upload signer (lib/private-blob-upload.ts): assertPathnameFree, so a
 *    workspace cannot reserve a pathname another upload already holds.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logWarn } from "@/lib/logger";
import { privateBlobAuth, privateBlobExists } from "@/lib/private-blob";
import { storedUploadPathname } from "@/lib/private-blob-paths";

/** Whether this workspace recorded a reservation for a store pathname. */
export async function holdsReservation(tenantId: string, pathname: string): Promise<boolean> {
  const row = await withTenant({ tenantId }, () =>
    prisma.storageReservation.findFirst({ where: { tenantId, pathname }, select: { id: true } }),
  );
  return row !== null;
}

/** A Vercel Blob store host, public or private, this store's or another's. */
export function isBlobStoreHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "blob.vercel-storage.com" || host.endsWith(".blob.vercel-storage.com");
}

/**
 * - "owned": a stored upload this workspace reserved. Save it.
 * - "outside": an http(s) link to somewhere other than a Blob store. Save it
 *   where the route takes pasted links; nothing here reads or deletes it.
 * - "refused": anything else. Another workspace's stored file, a stored file
 *   from before reservations existed, a Blob store URL that is not an upload
 *   path, or a string that is not an absolute link at all (a bare pathname
 *   would be read from the shared store as is).
 */
export type StoredUrlVerdict = "owned" | "outside" | "refused";

/** Decide whether a URL from a request may be saved on this workspace's row. */
export async function checkStoredUrl(tenantId: string, url: string): Promise<StoredUrlVerdict> {
  const pathname = storedUploadPathname(url);
  if (pathname) return (await holdsReservation(tenantId, pathname)) ? "owned" : "refused";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "refused";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "refused";
  if (isBlobStoreHost(parsed.hostname)) return "refused";
  return "outside";
}

/** What a route answers when checkStoredUrl refuses a URL. */
export const REFUSED_STORED_URL_MESSAGE =
  "That file link can't be attached here. Upload the file, or paste a link to where it is stored.";

/**
 * Delete a stored upload's bytes, only when this workspace reserved them.
 * Deletes by pathname, never by the row's URL, so the host a URL names cannot
 * point the delete anywhere else.
 *
 * - "deleted": the bytes are gone from the store.
 * - "kept": nothing was deleted. The URL is an outside link, a file from
 *   before reservations existed, or another workspace's file. The caller still
 *   removes its own row; the bytes stay where they are.
 *
 * A failed store delete throws, so the route stops before removing the row and
 * the file can be deleted again. Call it before deleting the row, and
 * releaseUploadStorage (lib/billing/storage-release.ts) after.
 */
export async function deleteOwnedUpload(
  tenantId: string,
  storedUrl: string | null | undefined,
  deps: { deleteBlob?: (pathname: string) => Promise<void> } = {},
): Promise<"deleted" | "kept"> {
  const pathname = storedUploadPathname(storedUrl);
  if (!pathname) return "kept";
  if (!(await holdsReservation(tenantId, pathname))) {
    logWarn(
      { route: "private-blob-ownership", pathname },
      "Kept a stored file this workspace has no reservation for; only its row is removed",
    );
    return "kept";
  }
  if (deps.deleteBlob) {
    await deps.deleteBlob(pathname);
  } else {
    const { del } = await import("@vercel/blob");
    await del(pathname, await privateBlobAuth());
  }
  return "deleted";
}

/** An upload signed onto a pathname another upload already holds. */
export class UploadPathTakenError extends Error {
  readonly httpStatus = 409;
  constructor() {
    super("That upload could not start. Please try the upload again.");
    this.name = "UploadPathTakenError";
  }
}

/**
 * Refuse to sign an upload onto a pathname the store already holds, unless
 * this workspace reserved it (a retried token request for its own upload).
 * Reserving a pathname is what lets a workspace attach and delete that file,
 * so a workspace must never reserve one another upload already wrote. When the
 * store cannot answer, this throws, and the upload does not start.
 */
export async function assertPathnameFree(
  tenantId: string | null,
  pathname: string,
  deps: { blobExists?: (pathname: string) => Promise<boolean> } = {},
): Promise<void> {
  if (tenantId && (await holdsReservation(tenantId, pathname))) return;
  if (await (deps.blobExists ?? privateBlobExists)(pathname)) throw new UploadPathTakenError();
}
