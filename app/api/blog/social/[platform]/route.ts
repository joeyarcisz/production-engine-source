import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";

const SUPPORTED = new Set(["twitter", "linkedin", "instagram"]);

async function POSTInner(
  _request: Request,
  { params }: { params: Promise<{ platform: string }> },
) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;
  const { platform } = await params;
  if (!SUPPORTED.has(platform)) {
    return NextResponse.json(
      { error: "Unsupported social platform" },
      { status: 404 },
    );
  }

  // CLONE-NOTE: outbound social publishing is provider-gated. The complete
  // admin control remains visible and fails with an explicit configuration
  // response until tenant-owned credentials are connected.
  return NextResponse.json(
    { error: `${platform} publishing is not configured for this workspace` },
    { status: 503 },
  );
}

export const POST = withTenantRoute(POSTInner);
