import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "@/lib/portal-types";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { declaredUploadBytes, reserveUploadBytes, UsageCapError } from "@/lib/billing/usage-caps";

/**
 * Blob upload token route for the post pipeline (localization variants and
 * traffic packages).
 *
 * The generic /api/uploads route exists, but the post pipeline also takes
 * subtitle and caption sidecars, whose content types are not in the shared
 * portal allowlist. This route is the same shape with those types added.
 *
 * Auth lives inside onBeforeGenerateToken so the Blob completion callback,
 * which arrives from Vercel without the admin cookie, is not rejected. Same
 * pattern as /api/production/projects/[id]/files/upload.
 *
 * Uploads are stored with access: "private" (set client side by FileUpload).
 * Reads go through the proxy routes at /api/traffic/localizations/[id]/file
 * and /api/traffic/packages/[id]/file.
 */
const TRAFFIC_ALLOWED_CONTENT_TYPES = [
  ...ALLOWED_FILE_TYPES,
  "application/x-subrip",
  "text/vtt",
  "text/plain",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/aac",
];

async function POSTInner(request: Request) {
  try {
    const body = (await request.json()) as HandleUploadBody;

    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (_pathname, clientPayload) => {
        const authError = await authorizeRequest({ adminOnly: true });
        if (authError) throw new Error("Unauthorized");

        // A capped workspace reserves the declared size first and is signed
        // for exactly that (lib/billing/usage-caps.ts).
        const maximumSizeInBytes = await reserveUploadBytes({
          tenantId: requireTenant().tenantId,
          declaredBytes: declaredUploadBytes(clientPayload),
          routeGrantBytes: MAX_FILE_SIZE,
        });
        return {
          addRandomSuffix: true,
          allowedContentTypes: TRAFFIC_ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes,
        };
      },
      onUploadCompleted: async () => {
        // The form posts the returned blob URL to the traffic API, so there
        // is no row to create here.
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (err) {
    if (err instanceof UsageCapError) {
      return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    }
    logError({ route: "POST /api/traffic/uploads" }, err);
    const message = err instanceof Error ? err.message : "";
    if (message === "Unauthorized") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json(
      { error: "The upload did not go through. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
