import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { dollarsToCents } from "@/lib/money";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";
import { budgetBaselineIsLocked } from "@/lib/estimate-budget";

const Body = z.object({
  category: z.string().trim().min(1).max(64).optional(), description: z.string().trim().min(1).max(500).optional(),
  rate: z.number().finite().min(0).optional(), quantity: z.number().finite().min(0).optional(), days: z.number().finite().min(0).optional(),
  otRate: z.number().finite().min(0).optional(), otHours: z.number().finite().min(0).optional(), markupPercent: z.number().finite().min(0).max(1_000).optional(),
  actual: z.number().finite().min(0).nullable().optional(), notes: z.string().max(5_000).nullable().optional(), sortOrder: z.number().int().min(0).optional(),
  taxable: z.boolean().optional(),
});

function changesLockedBaseline(body: z.infer<typeof Body>): boolean {
  return [
    "category",
    "description",
    "rate",
    "quantity",
    "days",
    "otRate",
    "otHours",
    "markupPercent",
    "sortOrder",
    "taxable",
  ].some((key) => body[key as keyof typeof body] !== undefined);
}

async function PATCH_inner(request: Request, { params }: { params: Promise<{ id: string; itemId: string }> }) {
  const authError = await authorizeRequest(); if (authError) return authError;
  const { id, itemId } = await params;
  const parsed = Body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
  const item = await prisma.budgetLineItem.findFirst({
    where: { id: itemId, budget: { projectId: id } },
    select: {
      id: true,
      budget: { select: { acceptedEstimateId: true, baselineLockedAt: true } },
    },
  });
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = parsed.data;
  if (budgetBaselineIsLocked(item.budget) && changesLockedBaseline(b)) {
    return NextResponse.json(
      { error: "Accepted budget baseline is locked; only actual amount and internal notes remain editable" },
      { status: 409 },
    );
  }
  const updated = await prisma.budgetLineItem.update({ where: { id: itemId }, data: {
    ...(b.category !== undefined ? { category: b.category } : {}), ...(b.description !== undefined ? { description: b.description } : {}),
    ...(b.rate !== undefined ? { unitRateCents: dollarsToCents(b.rate) } : {}), ...(b.quantity !== undefined ? { quantity: b.quantity } : {}),
    ...(b.days !== undefined ? { days: b.days } : {}), ...(b.otRate !== undefined ? { overtimeRateCents: dollarsToCents(b.otRate) } : {}),
    ...(b.otHours !== undefined ? { overtimeHours: b.otHours } : {}), ...(b.markupPercent !== undefined ? { markupBps: Math.round(b.markupPercent * 100) } : {}),
    ...(b.actual !== undefined ? { actualCents: b.actual === null ? null : dollarsToCents(b.actual) } : {}), ...(b.notes !== undefined ? { notes: b.notes } : {}),
    ...(b.sortOrder !== undefined ? { sortOrder: b.sortOrder } : {}),
    ...(b.taxable !== undefined ? { taxable: b.taxable } : {}),
  } });
  return NextResponse.json(updated);
}

async function DELETE_inner(_: Request, { params }: { params: Promise<{ id: string; itemId: string }> }) {
  const authError = await authorizeRequest(); if (authError) return authError;
  const { id, itemId } = await params;
  const item = await prisma.budgetLineItem.findFirst({
    where: { id: itemId, budget: { projectId: id } },
    select: {
      id: true,
      budget: { select: { acceptedEstimateId: true, baselineLockedAt: true } },
    },
  });
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (budgetBaselineIsLocked(item.budget)) {
    return NextResponse.json(
      { error: "Accepted budget baseline is locked; approve a revised estimate to remove lines" },
      { status: 409 },
    );
  }
  await prisma.budgetLineItem.delete({ where: { id: itemId } });
  return NextResponse.json({ ok: true });
}

export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
