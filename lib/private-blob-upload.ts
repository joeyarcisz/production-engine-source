/**
 * Browser-direct uploads into the private store (lib/private-blob.ts).
 *
 * This replaces handleUpload from @vercel/blob/client, which mints a client
 * token from BLOB_READ_WRITE_TOKEN. Production has none, so handleUpload threw
 * before the route's own checks ran and every upload answered 500. The
 * presigned flow gets the same result from OIDC: the server issues a
 * delegation scoped to one pathname and the `put` operation, signs a URL with
 * it, and the browser PUTs the bytes straight to Blob. The completion callback
 * is verified against the store's webhook key instead of a token.
 *
 * `onBeforeGenerateToken` keeps its name and its job: it is where a route
 * authorizes the upload, and whatever it throws is the route's answer.
 */
import { issueSignedToken } from "@vercel/blob";
import {
  handleUploadPresigned,
  type HandleUploadOptions,
  type HandleUploadPresignedBody,
} from "@vercel/blob/client";
import { privateBlobAuth, privateBlobWebhookPublicKey } from "@/lib/private-blob";
import { isUploadPathname, type PrivateUploadKind } from "@/lib/private-blob-paths";
import { getTenant } from "@/lib/tenant-context";
import { declaredUploadBytes, reserveUploadBytes } from "@/lib/billing/usage-caps";
import { assertPathnameFree } from "@/lib/private-blob-ownership";

export type PrivateUploadBody = HandleUploadPresignedBody;

export interface PrivateUploadGrant {
  maximumSizeInBytes?: number;
  allowedContentTypes?: string[];
  tokenPayload?: string | null;
}

export interface PrivateUploadOptions {
  body: PrivateUploadBody;
  request: Request;
  /**
   * Which pathname shape the browser must use (lib/private-blob-paths.ts).
   * "linked" uploads are readable by link, so a route opts in explicitly.
   */
  kind?: PrivateUploadKind;
  onBeforeGenerateToken: (
    pathname: string,
    clientPayload: string | null,
  ) => Promise<PrivateUploadGrant>;
  onUploadCompleted?: HandleUploadOptions["onUploadCompleted"];
}

/** A signed upload URL outlives a slow start, not a lost tab. */
const UPLOAD_WINDOW_MS = 60 * 60 * 1000;

export class PrivateUploadPathError extends Error {
  constructor() {
    super("Upload path is invalid");
    this.name = "PrivateUploadPathError";
  }
}

export async function handlePrivateUpload({
  body,
  request,
  kind = "proxied",
  onBeforeGenerateToken,
  onUploadCompleted,
}: PrivateUploadOptions) {
  return handleUploadPresigned({
    body,
    request,
    webhookPublicKey: privateBlobWebhookPublicKey(),
    getSignedToken: async (pathname, clientPayload) => {
      const grant = await onBeforeGenerateToken(pathname, clientPayload);
      // After the route's checks, so their refusals keep their own answers,
      // and before anything is signed: a proxied upload can never be signed
      // under the linked prefix, or land outside its own.
      if (!isUploadPathname(kind, pathname)) throw new PrivateUploadPathError();
      // The workspace reserves the declared size against its plan's storage
      // (lib/billing/usage-caps.ts) before anything is signed and is signed for
      // no more. The reservation is recorded under this pathname, so deleting
      // the file gives it back. A full workspace throws UsageCapError here,
      // which the route answers.
      const tenantId = getTenant()?.tenantId ?? null;
      // Reserving a pathname is what lets a workspace attach and delete that
      // file (lib/private-blob-ownership.ts), so a pathname another upload
      // already wrote is refused unless this workspace reserved it itself.
      await assertPathnameFree(tenantId, pathname);
      const maximumSizeInBytes = tenantId
        ? await reserveUploadBytes({
            tenantId,
            declaredBytes: declaredUploadBytes(clientPayload),
            routeGrantBytes: grant.maximumSizeInBytes,
            pathname,
          })
        : grant.maximumSizeInBytes;
      const token = await issueSignedToken({
        ...(await privateBlobAuth()),
        // One pathname, write only. The browser picks a pathname with a random
        // id in it (lib/private-blob-upload-client.ts), and overwrite stays off.
        pathname,
        operations: ["put"],
        validUntil: Date.now() + UPLOAD_WINDOW_MS,
        maximumSizeInBytes,
        allowedContentTypes: grant.allowedContentTypes,
      });
      return {
        token,
        urlOptions: {
          maximumSizeInBytes,
          allowedContentTypes: grant.allowedContentTypes,
          tokenPayload: grant.tokenPayload ?? null,
        },
      };
    },
    onUploadCompleted,
  });
}
