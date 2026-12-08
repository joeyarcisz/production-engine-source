import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { handlePrivateUpload, type PrivateUploadBody } from "@/lib/private-blob-upload";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { UploadPathTakenError } from "@/lib/private-blob-ownership";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id: projectId } = await params;

    const closedRefusal = await refuseIfProjectClosed(projectId, "upload to the board");
    if (closedRefusal) return closedRefusal;

    const body = (await request.json()) as PrivateUploadBody;

    const jsonResponse = await handlePrivateUpload({
      body,
      request,
      kind: "linked",
      // Any file type and size, as before. The element is created client-side
      // with the returned link, so there is no completion callback.
      onBeforeGenerateToken: async () => ({}),
    });

    return NextResponse.json(jsonResponse);
  } catch (err) {
    // A workspace out of storage (lib/billing/usage-caps.ts), or an upload
    // onto a pathname already taken (lib/private-blob-ownership.ts), hears why.
    if (err instanceof UsageCapError || err instanceof UploadPathTakenError) {
      return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    }
    logError({ route: "POST /api/production/boards/upload" }, err);
    // No authored throws in this handler's token callback, so anything
    // caught here is raw Blob/parser text. Never surface it to the browser.
    return NextResponse.json(
      { error: "The upload did not go through. Please try again." },
      { status: 500 },
    );
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
