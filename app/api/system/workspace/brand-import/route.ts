import { NextResponse } from "next/server";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { requireTenant } from "@/lib/tenant-context";
import {
  BrandImportError,
  importBrandFromWebsite,
} from "@/lib/website-brand-import";

/**
 * Read a brand off the workspace's website and hand it back for the settings
 * form to stage. Nothing is saved here: the admin reviews, then saves.
 */
async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  if (requireTenant().writable === false) {
    return NextResponse.json(
      {
        error: "This workspace is read-only.",
        recovery: "Resolve billing before importing a brand.",
      },
      { status: 402 },
    );
  }

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  if (!body || typeof body.url !== "string" || body.url.length > 2048) {
    return NextResponse.json({ error: "Enter your website address." }, { status: 400 });
  }

  try {
    const brand = await importBrandFromWebsite(body.url, {
      tenantId: requireTenant().tenantId,
      origin: new URL(request.url).origin,
    });
    return NextResponse.json({ brand });
  } catch (error) {
    if (error instanceof BrandImportError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    logError({ route: "POST /api/system/workspace/brand-import" }, error);
    return NextResponse.json(
      { error: "The brand import did not finish. Try again, or upload a logo." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
