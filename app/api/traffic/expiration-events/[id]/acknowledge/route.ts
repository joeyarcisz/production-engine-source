import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
async function POSTInner(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const existing = await prisma.expirationEvent.findFirst({
    where: { id },
    select: { id: true, acknowledgedAt: true },
  });
  if (!existing)
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (existing.acknowledgedAt)
    return NextResponse.json(
      { error: "Already acknowledged" },
      { status: 409 },
    );
  return NextResponse.json(
    await prisma.expirationEvent.update({
      where: { id },
      data: { acknowledgedAt: new Date(), acknowledgedByUserId: auth.id },
    }),
  );
}
export const POST = withTenantRoute(POSTInner);
