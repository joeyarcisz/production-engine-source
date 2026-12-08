import { OverageLadderStep } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { nextLadderStep } from "@/lib/overage-ladder";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) { const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth; const { id } = await params; const row = await prisma.overageRequest.findFirst({ where: { id } }); if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 }); const body = await request.json(); const expected = nextLadderStep(row.currentStep); if (!expected || body.toStep !== expected) return NextResponse.json({ error: "Invalid next step" }, { status: 400 }); const updated = await prisma.$transaction(async (tx) => { await tx.overageTransition.create({ data: { tenantId: auth.tenantId, overageRequestId: id, fromStep: row.currentStep, toStep: expected as OverageLadderStep, transitionedByUserId: auth.id } }); return tx.overageRequest.update({ where: { id }, data: { currentStep: expected as OverageLadderStep } }); }); return NextResponse.json({ ...updated, amount: updated.amountCents / 100 }); }
export const POST = withTenantRoute(POST_inner);
