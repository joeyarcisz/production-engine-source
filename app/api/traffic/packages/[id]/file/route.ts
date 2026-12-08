import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { streamPrivateBlob } from "@/lib/blob-proxy";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";

/**
 * Admin-authenticated read path for a packaged traffic asset.
 *
 * Uploads from TrafficPackageForm are private blobs, which cannot be linked
 * directly. Rows whose fileUrl was pasted (an asset already hosted
 * elsewhere) fall through streamPrivateBlob's redirect fallback, so both
 * shapes resolve from the same link.
 */
async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;

  try {
    const { id } = await params;
    const pkg = await prisma.trafficPackage.findFirst({
      where: { id },
      select: { fileUrl: true, fileName: true },
    });
    if (!pkg?.fileUrl) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return streamPrivateBlob(
      pkg.fileUrl,
      "GET /api/traffic/packages/[id]/file",
      pkg.fileName ? { fileName: pkg.fileName } : {},
    );
  } catch (error) {
    logError({ route: "GET /api/traffic/packages/[id]/file" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
