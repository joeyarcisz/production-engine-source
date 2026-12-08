/**
 * Credentials for the project's private Blob store, the one treatment images,
 * W-9s and workspace logos already use (TREATMENT_BLOB_STORE_ID, reached by
 * OIDC). Production has no BLOB_READ_WRITE_TOKEN, so any Blob call that leans
 * on the SDK's automatic auth fails there: handleUpload throws "No read-write
 * token found", and get() with OIDC but no storeId throws before fetching.
 *
 * Every call that reads, writes or deletes a client upload passes these
 * explicitly, so the SDK never falls back to another store or to a token.
 */
export class PrivateBlobUnavailableError extends Error {
  readonly httpStatus = 503;

  constructor(reason: string) {
    super(`Private file storage is not configured: ${reason}`);
    this.name = "PrivateBlobUnavailableError";
  }
}

export interface PrivateBlobAuth {
  storeId: string;
  oidcToken: string;
}

export function privateBlobStoreId(): string {
  const storeId = process.env.TREATMENT_BLOB_STORE_ID?.trim();
  if (!storeId) throw new PrivateBlobUnavailableError("TREATMENT_BLOB_STORE_ID is not set");
  return storeId;
}

/**
 * Functions receive the OIDC token in request context, not necessarily the
 * environment, and it rotates, so it is resolved afresh for every call.
 */
export async function privateBlobAuth(): Promise<PrivateBlobAuth> {
  const storeId = privateBlobStoreId();
  let oidcToken = "";
  try {
    const { getVercelOidcToken } = await import("@vercel/oidc");
    oidcToken = (await getVercelOidcToken()).trim();
  } catch {
    // Fall through to the refusal below rather than to the SDK's defaults.
  }
  if (!oidcToken) throw new PrivateBlobUnavailableError("no Vercel OIDC token in this runtime");
  return { storeId, oidcToken };
}

/** The key that verifies the store's upload-completed callbacks (Ed25519). */
export function privateBlobWebhookPublicKey(): string {
  const key = process.env.TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY?.trim();
  if (!key) throw new PrivateBlobUnavailableError("TREATMENT_BLOB_WEBHOOK_PUBLIC_KEY is not set");
  return key;
}

/**
 * Whether the private store holds a pathname. Throws when it cannot tell, so
 * a caller deciding something from the answer fails closed.
 */
export async function privateBlobExists(pathname: string): Promise<boolean> {
  const { head, BlobNotFoundError } = await import("@vercel/blob");
  try {
    await head(pathname, await privateBlobAuth());
    return true;
  } catch (error) {
    if (error instanceof BlobNotFoundError) return false;
    throw error;
  }
}
