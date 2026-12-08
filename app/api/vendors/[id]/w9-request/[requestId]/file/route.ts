import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { streamPrivateBlob } from "@/lib/blob-proxy";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getTreatmentBlobStore } from "@/lib/treatment-blob-store";

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; requestId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id, requestId } = await params;
    const download = new URL(request.url).searchParams.get("download") === "1";
    const w9Request = await prisma.w9Request.findFirst({
      where: {
        id: requestId,
        vendorId: id,
        tenantId: user.tenantId,
        status: "RECEIVED",
      },
      select: {
        fileUrl: true,
        fileName: true,
        fileType: true,
      },
    });

    if (!w9Request?.fileUrl) {
      return NextResponse.json({ error: "W-9 file not found" }, { status: 404 });
    }

    // Uploads since the private-store move save the store key; older rows hold
    // a provider URL and keep the old proxy.
    if (w9Request.fileUrl.startsWith("w9-requests/")) {
      const bytes = await getTreatmentBlobStore().get(w9Request.fileUrl);
      if (!bytes) {
        return NextResponse.json({ error: "W-9 file not found" }, { status: 404 });
      }
      const safeName = (w9Request.fileName || "W-9").replace(/[\u0022\\\r\n]/g, "");
      return new Response(Buffer.from(bytes), {
        status: 200,
        headers: {
          "Content-Type": w9Request.fileType || "application/octet-stream",
          "Content-Length": String(bytes.byteLength),
          "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    return streamPrivateBlob(
      w9Request.fileUrl,
      "GET /api/vendors/[id]/w9-request/[requestId]/file",
    );
  } catch (error) {
    logError(
      { route: "GET /api/vendors/[id]/w9-request/[requestId]/file" },
      error,
    );
    return NextResponse.json({ error: "Failed to load W-9 file" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
