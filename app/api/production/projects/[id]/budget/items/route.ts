import { NextResponse } from "next/server";
import { z } from "zod";
import { RateType } from "@prisma/client";
import { authorizeRequest } from "@/lib/admin-auth";
import { dollarsToCents } from "@/lib/money";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { formatZodError } from "@/lib/validations";
import { budgetBaselineIsLocked } from "@/lib/estimate-budget";

const positive = z.number().finite().min(0);
const Body = z.object({
  category: z.string().trim().min(1).max(64),
  description: z.string().trim().min(1).max(500),
  rate: positive.max(10_000_000).optional(),
  rateType: z.nativeEnum(RateType).optional(),
  quantity: positive.max(9_999).optional(),
  days: positive.max(365).optional(),
  otRate: positive.max(10_000_000).optional(),
  otHours: positive.max(9_999).optional(),
  markupPercent: positive.max(1_000).optional(),
  actual: positive.max(10_000_000).nullable().optional(),
  notes: z.string().trim().max(5_000).nullable().optional(),
  taxable: z.boolean().optional(),
});

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest(); if (authError) return authError;
  const { id } = await params;
  const parsed = Body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
  const body = parsed.data;
  const budget = await prisma.projectBudget.findFirst({ where: { projectId: id } });
  if (!budget) return NextResponse.json({ error: "Budget not found" }, { status: 404 });
  if (budgetBaselineIsLocked(budget)) {
    return NextResponse.json(
      { error: "Accepted budget baseline is locked; approve a revised estimate to add lines" },
      { status: 409 },
    );
  }
  const maxSort = await prisma.budgetLineItem.aggregate({ where: { budgetId: budget.id, category: body.category }, _max: { sortOrder: true } });
  const item = await prisma.budgetLineItem.create({ data: {
    tenantId: budget.tenantId, budgetId: budget.id, category: body.category,
    description: body.description, unitRateCents: dollarsToCents(body.rate ?? 0),
    rateType: body.rateType ?? "DAY", quantity: body.quantity ?? 1, days: body.days ?? 1,
    overtimeRateCents: dollarsToCents(body.otRate ?? 0), overtimeHours: body.otHours ?? 0,
    markupBps: Math.round((body.markupPercent ?? 0) * 100),
    actualCents: body.actual === null || body.actual === undefined ? null : dollarsToCents(body.actual),
    notes: body.notes ?? null, taxable: body.taxable ?? false,
    sortOrder: (maxSort._max.sortOrder ?? -1) + 1,
  } });
  return NextResponse.json(item, { status: 201 });
}

export const POST = withTenantRoute(POST_inner);
