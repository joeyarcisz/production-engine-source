import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

async function DELETEInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const invite = await prisma.membershipInvite.findFirst({
    where: { id, acceptedAt: null },
    select: { id: true },
  });
  if (!invite)
    return NextResponse.json(
      { error: "Invitation not found" },
      { status: 404 },
    );
  await prisma.membershipInvite.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
  return new NextResponse(null, { status: 204 });
}

export const DELETE = withTenantRoute(DELETEInner);
