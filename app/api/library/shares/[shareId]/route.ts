import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function DELETEInner(
  _request: Request,
  { params }: { params: Promise<{ shareId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { shareId } = await params;
  const share = await prisma.companyDocumentShare.findFirst({
    where: { id: shareId },
    select: { id: true, revokedAt: true },
  });
  if (!share) return NextResponse.json({ error: "Share link not found" }, { status: 404 });
  if (!share.revokedAt) {
    await prisma.companyDocumentShare.update({ where: { id: share.id }, data: { revokedAt: new Date() } });
  }
  return NextResponse.json({ revoked: true });
}

export const DELETE = withTenantRoute(DELETEInner);
