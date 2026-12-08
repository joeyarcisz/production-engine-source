import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { canTransitionChangeOrder } from "@/lib/change-orders";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;
  const { id } = await params;
  const order = await prisma.changeOrder.findFirst({ where: { id } });
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canTransitionChangeOrder(order.status, "approved")) {
    return NextResponse.json(
      { error: `Cannot approve from ${order.status}` },
      { status: 409 },
    );
  }
  const flip = await prisma.changeOrder.updateMany({
    where: { id, status: "submitted" },
    data: { status: "approved", approvedAt: new Date() },
  });
  if (flip.count === 0) {
    return NextResponse.json(
      { error: "Change order already approved" },
      { status: 409 },
    );
  }
  return NextResponse.json(
    await prisma.changeOrder.findFirst({ where: { id } }),
  );
}

export const POST = withTenantRoute(POST_inner);
