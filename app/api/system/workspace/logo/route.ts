import { NextResponse } from "next/server";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { UsageCapError } from "@/lib/billing/usage-caps";
import { requireSystemAdmin } from "@/lib/system-access";
import { requireTenant } from "@/lib/tenant-context";
import { normalizeWorkspaceLogo, storeWorkspaceLogo } from "@/lib/workspace-logo-store";

/**
 * Manual workspace logo upload. The file comes to the server as multipart
 * form data, is normalized to a trimmed PNG of at most 512px through sharp,
 * and lands in the private logo store (lib/workspace-logo-store.ts).
 *
 * This used to hand the browser a Vercel Blob client token (handleUpload),
 * which needs BLOB_READ_WRITE_TOKEN. Production has none, so every upload
 * failed with "No blob credentials found", the same failure PR #747 fixed
 * for the website brand import.
 */
// Vercel Functions refuse request bodies over 4.5 MB.
const MAX_LOGO_SIZE = 4 * 1024 * 1024;
const SUPPORTED_LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function invalid(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  if (requireTenant().writable === false) {
    return NextResponse.json(
      {
        error: "This workspace is read-only.",
        recovery: "Resolve billing before uploading a new workspace logo.",
      },
      { status: 402 },
    );
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return invalid("Choose a logo file to upload.");
  if (!SUPPORTED_LOGO_TYPES.has(file.type)) {
    return invalid("Choose a PNG, JPEG, or WebP image.");
  }
  if (file.size > MAX_LOGO_SIZE) return invalid("Logo must be 4 MB or smaller.", 413);

  const png = await normalizeWorkspaceLogo(Buffer.from(await file.arrayBuffer()));
  if (!png) return invalid("That file could not be read as an image.", 422);

  try {
    const url = await storeWorkspaceLogo(png, {
      tenantId: requireTenant().tenantId,
      origin: new URL(request.url).origin,
    });
    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof UsageCapError) {
      return NextResponse.json({ error: error.message }, { status: error.httpStatus });
    }
    logError({ route: "POST /api/system/workspace/logo" }, error);
    return NextResponse.json(
      { error: "The logo upload did not go through. Please try again." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
