import { NextResponse } from "next/server";
import { requireAdminUser, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) { const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const { id } = await params; const row = await prisma.overageRequest.findFirst({ where: { id } }); if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 }); const body = await request.json(); const deniedChangeOrder = await assertRelationTenant(prisma.changeOrder, typeof body.changeOrderId === "string" ? body.changeOrderId : null); if (deniedChangeOrder) return deniedChangeOrder; const resolution = typeof body.resolution === "string" && body.resolution.trim() ? body.resolution.trim() : null; const updated = await prisma.overageRequest.update({ where: { id }, data: { resolvedAt: new Date(), resolvedByUserId: auth.id, resolution, changeOrderId: typeof body.changeOrderId === "string" && body.changeOrderId ? body.changeOrderId : null } }); return NextResponse.json({ ...updated, amount: updated.amountCents / 100 }); }
export const POST = withTenantRoute(POST_inner);
