import { NextResponse } from "next/server";
import { handlePrivateUpload, type PrivateUploadBody } from "@/lib/private-blob-upload";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { UploadPathTakenError } from "@/lib/private-blob-ownership";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";

// Client logo upload for Project.clientLogoUrl.
// The browser uploads straight into the private store after this handler
// validates the session and signs one pathname (lib/private-blob-upload.ts).
// The returned link (/api/uploads/file/links/...) is stored on the project
// via a follow-up PATCH, so there is no completion callback.
// PE seam: donor's cookie check is the twin's authorizeRequest (matches the
// boards/upload precedent).

async function POSTInner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const body = (await request.json()) as PrivateUploadBody;

    const jsonResponse = await handlePrivateUpload({
      body,
      request,
      kind: "linked",
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: [
          "image/jpeg",
          "image/png",
          "image/webp",
          "image/gif",
          "image/svg+xml",
        ],
        // 4MB ceiling: logos should be small
        maximumSizeInBytes: 4 * 1024 * 1024,
      }),
    });

    return NextResponse.json(jsonResponse);
  } catch (err) {
    // A workspace out of storage (lib/billing/usage-caps.ts), or an upload
    // onto a pathname already taken (lib/private-blob-ownership.ts), hears why.
    if (err instanceof UsageCapError || err instanceof UploadPathTakenError) {
      return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    }
    logError({ route: "POST /api/production/projects/upload/logo" }, err);
    // No authored throws in this handler's token callback, so anything
    // caught here is raw Blob/parser text. Never surface it to the browser.
    return NextResponse.json(
      { error: "The upload did not go through. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
