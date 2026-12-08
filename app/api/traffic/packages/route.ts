import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import { listTrafficPackages } from "@/lib/traffic-collection-reads";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { checkStoredUrl, REFUSED_STORED_URL_MESSAGE } from "@/lib/private-blob-ownership";
const schema = z.object({
  versionVariantId: z.string().min(1),
  destination: z.string().trim().min(1),
  specUrl: z.string().optional(),
  fileName: z.string().optional(),
  fileUrl: z.string().optional(),
  packagedAt: z.string().datetime().optional(),
  notes: z.string().optional(),
});
async function POSTInner(r: Request) {
  const a = await requireAdminUser();
  if (a instanceof NextResponse) return a;
  const p = schema.safeParse(await r.json());
  if (!p.success)
    return NextResponse.json(
      { error: zodMessage(p.error) },
      { status: 400 },
    );
  // The file route streams fileUrl with the private store's credentials.
  if (p.data.fileUrl && (await checkStoredUrl(a.tenantId, p.data.fileUrl)) === "refused")
    return NextResponse.json({ error: REFUSED_STORED_URL_MESSAGE }, { status: 400 });
  const version = await prisma.versionVariant.findFirst({
    where: { id: p.data.versionVariantId },
    select: { id: true, projectId: true },
  });
  if (!version)
    return NextResponse.json({ error: "Version not found" }, { status: 404 });

  const closedRefusal = await refuseIfProjectClosed(
    version.projectId,
    "create a delivery package",
  );
  if (closedRefusal) return closedRefusal;

  return NextResponse.json(
    await prisma.trafficPackage.create({
      data: {
        tenantId: a.tenantId,
        ...p.data,
        specUrl: p.data.specUrl || null,
        fileName: p.data.fileName || null,
        fileUrl: p.data.fileUrl || null,
        notes: p.data.notes || null,
        packagedAt: p.data.packagedAt
          ? new Date(p.data.packagedAt)
          : p.data.fileUrl
            ? new Date()
            : null,
      },
    }),
    { status: 201 },
  );
}
export const POST = withTenantRoute(POSTInner);

async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  try {
    return NextResponse.json(
      await listTrafficPackages({
        versionVariantId:
          url.searchParams.get("versionVariantId") ?? undefined,
        destination: url.searchParams.get("destination") ?? undefined,
        projectId: url.searchParams.get("projectId") ?? undefined,
      }),
    );
  } catch (error) {
    console.error("GET /api/traffic/packages", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
