import { FundingMilestoneKind } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { writeRevenueLedgerEntry } from "@/lib/revenue-ledger";
import { withTenantRoute } from "@/lib/route-tenant";

const kinds = new Set(Object.values(FundingMilestoneKind));
const shape = <T extends { amountCents: number | null }>(row: T) => ({ ...row, amount: row.amountCents == null ? null : row.amountCents / 100 });

async function GET_inner(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  const { projectId } = await params; const denied = await assertProjectTenant(projectId, auth.tenantId); if (denied) return denied;
  const status = await prisma.fundingStatus.findFirst({ where: { projectId }, select: { id: true } });
  if (!status) return NextResponse.json([]);
  const rows = await prisma.fundingMilestone.findMany({ where: { fundingStatusId: status.id }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] });
  return NextResponse.json(rows.map(shape));
}

async function POST_inner(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  const { projectId } = await params; const denied = await assertProjectTenant(projectId, auth.tenantId); if (denied) return denied;
  const body = await request.json(); const label = typeof body.label === "string" ? body.label.trim() : "";
  if (!label || typeof body.kind !== "string" || !kinds.has(body.kind as FundingMilestoneKind)) return NextResponse.json({ error: "Kind and label are required" }, { status: 400 });
  const amountCents = body.amount == null ? null : Math.round(Number(body.amount) * 100);
  if (amountCents != null && (!Number.isFinite(amountCents) || amountCents < 0)) return NextResponse.json({ error: "Invalid amount" }, { status: 400 });
  const status = await prisma.fundingStatus.upsert({ where: { tenantId_projectId: { tenantId: auth.tenantId, projectId } }, create: { tenantId: auth.tenantId, projectId }, update: {} });
  const row = await prisma.fundingMilestone.create({ data: { tenantId: auth.tenantId, fundingStatusId: status.id, kind: body.kind as FundingMilestoneKind, label, amountCents, dueDate: body.dueDate ? new Date(body.dueDate) : null } });
  if (amountCents && amountCents > 0) await writeRevenueLedgerEntry({ projectId, sourceType: "funding_milestone", sourceId: row.id, lifecycleStage: "expected", category: row.kind, label: `Expected: ${row.label}`, amountCents, expectedAt: row.dueDate }).catch(() => undefined);
  return NextResponse.json(shape(row), { status: 201 });
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
