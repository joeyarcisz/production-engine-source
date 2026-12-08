import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import {
  canTransitionChangeOrder,
  changeOrderStatesThatCanTransitionTo,
} from "@/lib/change-orders";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const { id } = await params;
  const order = await prisma.changeOrder.findFirst({ where: { id } });
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canTransitionChangeOrder(order.status, "submitted")) {
    return NextResponse.json(
      { error: `Cannot submit from ${order.status}` },
      { status: 409 },
    );
  }
  // Guarded flip: the from-states go in the WHERE so the check and the write
  // are one operation. Without this, a concurrent decision between the read
  // above and this line would be overwritten instead of losing.
  const flip = await prisma.changeOrder.updateMany({
    where: { id, status: { in: changeOrderStatesThatCanTransitionTo("submitted") } },
    data: { status: "submitted", submittedAt: new Date() },
  });
  if (flip.count === 0) {
    return NextResponse.json(
      { error: "This change order was already decided. Reload and try again." },
      { status: 409 },
    );
  }
  return NextResponse.json(await prisma.changeOrder.findFirst({ where: { id } }));
}

export const POST = withTenantRoute(POST_inner);
