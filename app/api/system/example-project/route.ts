/**
 * Read what removing the guided example would delete, then delete it.
 *
 * GET is the honest half: the confirmation screen renders from this, so the
 * producer sees the real record counts and any of their own work that is tied
 * to the fixture BEFORE they press anything. DELETE re-checks both inside a
 * transaction and refuses rather than cascading (lib/example-project-removal.ts).
 */
import { NextResponse } from "next/server";

import { logError } from "@/lib/logger";
import {
  ExampleRemovalBlockedError,
  previewExampleRemoval,
  removeExampleProject,
} from "@/lib/example-project-removal";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { requireTenant } from "@/lib/tenant-context";

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const tenant = requireTenant();

  return NextResponse.json(await previewExampleRemoval(tenant.tenantId), {
    headers: { "cache-control": "private, no-store" },
  });
}

async function DELETEInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const tenant = requireTenant();
  if (tenant.writable === false) {
    return NextResponse.json(
      {
        error: "This workspace is read-only.",
        recovery: "Resolve billing to restore editing, AI generation, and sends.",
      },
      { status: 402 },
    );
  }

  try {
    const result = await removeExampleProject(tenant.tenantId);
    return NextResponse.json({
      removed: true,
      ...result,
      preview: await previewExampleRemoval(tenant.tenantId),
    });
  } catch (error) {
    if (error instanceof ExampleRemovalBlockedError) {
      // 409, not 400: the request was fine, the workspace state is not.
      return NextResponse.json(
        {
          error: error.message,
          blockers: error.blockers,
        },
        { status: 409 },
      );
    }
    logError({ route: "DELETE /api/system/example-project" }, error);
    return NextResponse.json(
      {
        error: "The guided example could not be removed.",
        recovery:
          "Nothing was deleted. The whole removal runs in one transaction, so the guided example is exactly as it was. Try again in a moment.",
      },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GETInner);
export const DELETE = withTenantRoute(DELETEInner);
