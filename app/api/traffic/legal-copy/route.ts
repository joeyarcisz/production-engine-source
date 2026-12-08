import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import { listLegalCopy } from "@/lib/traffic-collection-reads";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
const schema = z.object({
  versionVariantId: z.string().min(1),
  label: z.string().trim().min(1),
  bodyText: z.string().trim().min(1),
  substantiationUrl: z.string().optional(),
  approvedByUserId: z.string().optional(),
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
  const version = await prisma.versionVariant.findFirst({
    where: { id: p.data.versionVariantId },
    select: { id: true, projectId: true },
  });
  if (!version)
    return NextResponse.json({ error: "Version not found" }, { status: 404 });

  const closedRefusal = await refuseIfProjectClosed(
    version.projectId,
    "add legal copy",
  );
  if (closedRefusal) return closedRefusal;

  return NextResponse.json(
    await prisma.legalCopyVariant.create({
      data: {
        tenantId: a.tenantId,
        ...p.data,
        substantiationUrl: p.data.substantiationUrl || null,
        approvedByUserId: p.data.approvedByUserId || null,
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
      await listLegalCopy({
        versionVariantId:
          url.searchParams.get("versionVariantId") ?? undefined,
      }),
    );
  } catch (error) {
    console.error("GET /api/traffic/legal-copy", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
