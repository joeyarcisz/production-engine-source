import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { writeRevenueLedgerEntry } from "@/lib/revenue-ledger";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const row = await prisma.fundingMilestone.findFirst({ where: { id }, include: { fundingStatus: { select: { projectId: true } } } });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const triggeredAt = new Date(); const flip = await prisma.fundingMilestone.updateMany({ where: { id, triggered: false }, data: { triggered: true, triggeredAt } });
  if (!flip.count) return NextResponse.json({ error: "Milestone already triggered" }, { status: 409 });
  if (row.amountCents && row.amountCents > 0) await writeRevenueLedgerEntry({ projectId: row.fundingStatus.projectId, sourceType: "funding_milestone", sourceId: row.id, lifecycleStage: "paid", category: row.kind, label: `Triggered: ${row.label}`, amountCents: row.amountCents, paidAt: triggeredAt, occurredAt: triggeredAt });
  return NextResponse.json({ ...row, triggered: true, triggeredAt, amount: row.amountCents == null ? null : row.amountCents / 100 });
}

export const POST = withTenantRoute(POST_inner);
