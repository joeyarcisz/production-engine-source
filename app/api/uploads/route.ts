import { NextResponse } from "next/server";
import { handlePrivateUpload, type PrivateUploadBody } from "@/lib/private-blob-upload";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { UploadPathTakenError } from "@/lib/private-blob-ownership";
import { requireAdminUser } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "@/lib/portal-types";

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const body = (await request.json()) as PrivateUploadBody;
    const response = await handlePrivateUpload({
      body,
      request,
      kind: "linked",
      // The caller stores the returned link itself, so no completion callback.
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: ALLOWED_FILE_TYPES,
        maximumSizeInBytes: MAX_FILE_SIZE,
      }),
    });
    return NextResponse.json(response);
  } catch (err) {
    // A workspace out of storage (lib/billing/usage-caps.ts), or an upload
    // onto a pathname already taken (lib/private-blob-ownership.ts), hears why.
    if (err instanceof UsageCapError || err instanceof UploadPathTakenError) {
      return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    }
    return NextResponse.json(
      { error: "The upload did not go through. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
