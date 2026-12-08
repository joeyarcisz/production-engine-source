import { NextResponse } from "next/server";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

function shape<T extends { depositAmountCents: number | null; milestones: Array<{ amountCents: number | null }> }>(row: T) {
  return { ...row, depositAmount: row.depositAmountCents == null ? null : row.depositAmountCents / 100, milestones: row.milestones.map((item) => ({ ...item, amount: item.amountCents == null ? null : item.amountCents / 100 })) };
}

async function GET_inner(_request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  const { projectId } = await params; const denied = await assertProjectTenant(projectId, auth.tenantId); if (denied) return denied;
  const row = await prisma.fundingStatus.findFirst({ where: { projectId }, include: { milestones: { orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] } } });
  return NextResponse.json(row ? shape(row) : null);
}

async function PUT_inner(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  const { projectId } = await params; const denied = await assertProjectTenant(projectId, auth.tenantId); if (denied) return denied;
  const body = await request.json();
  const depositAmountCents = body.depositAmount == null ? null : Math.round(Number(body.depositAmount) * 100);
  if (depositAmountCents != null && (!Number.isFinite(depositAmountCents) || depositAmountCents < 0)) return NextResponse.json({ error: "Invalid deposit amount" }, { status: 400 });
  const data = { poNumber: typeof body.poNumber === "string" && body.poNumber.trim() ? body.poNumber.trim() : null, poCoveragePercent: Math.max(0, Math.min(100, Number(body.poCoveragePercent) || 0)), depositReceived: Boolean(body.depositReceived), depositAmountCents, retentionPercent: Math.max(0, Math.min(100, Number(body.retentionPercent) || 0)), notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null };
  const row = await prisma.fundingStatus.upsert({ where: { tenantId_projectId: { tenantId: auth.tenantId, projectId } }, create: { tenantId: auth.tenantId, projectId, ...data }, update: data, include: { milestones: { orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] } } });
  return NextResponse.json(shape(row));
}

export const GET = withTenantRoute(GET_inner);
export const PUT = withTenantRoute(PUT_inner);
