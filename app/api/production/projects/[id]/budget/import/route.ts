import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { withTenantRoute } from "@/lib/route-tenant";
import { budgetLineFromEstimateLine } from "@/lib/budget-import-line";
import { budgetBaselineIsLocked } from "@/lib/estimate-budget";

const CATEGORY_MAP: Record<string, string> = {
  PRE_PRO: "A",
  CREW: "B",
  GEAR: "G",
  POST: "H",
  TRAVEL: "D",
};

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();

    if (!body.estimateId) {
      return NextResponse.json({ error: "estimateId is required" }, { status: 400 });
    }

    const estimate = await prisma.estimate.findFirst({
      where: { id: body.estimateId },
      include: { lineItems: { orderBy: { sortOrder: "asc" } } },
    });

    if (!estimate || estimate.projectId !== id) {
      return NextResponse.json({ error: "Estimate not found or not linked to this project" }, { status: 404 });
    }

    if (estimate.lineItems.length === 0) {
      return NextResponse.json({ error: "Estimate has no line items to import" }, { status: 400 });
    }

    // Get or create budget. tenantId from estimate (already tenant-scoped via
    // findFirst above); extension re-stamps with session as defense-in-depth.
    let budget = await prisma.projectBudget.findFirst({ where: { projectId: id } });
    if (!budget) {
      budget = await prisma.projectBudget.create({
        data: { projectId: id, tenantId: estimate.tenantId },
      });
    }
    if (budgetBaselineIsLocked(budget)) {
      return NextResponse.json(
        { error: "Accepted budget baseline is locked; approve a revised estimate before importing" },
        { status: 409 },
      );
    }

    // Get current max sortOrder per category for additive import
    const existingMax = await prisma.budgetLineItem.groupBy({
      by: ["category"],
      where: { budgetId: budget.id },
      _max: { sortOrder: true },
    });
    const maxByCategory: Record<string, number> = {};
    for (const row of existingMax) {
      maxByCategory[row.category] = row._max.sortOrder ?? -1;
    }

    // Create line items
    for (const item of estimate.lineItems) {
      const aicpCategory = CATEGORY_MAP[item.category] ?? "I";
      const currentMax = maxByCategory[aicpCategory] ?? -1;
      const sortOrder = currentMax + 1;
      maxByCategory[aicpCategory] = sortOrder;

      const data = budgetLineFromEstimateLine(item);

      await prisma.budgetLineItem.create({
        data: {
          // tenantId from parent budget; extension re-stamps from session
          // as defense-in-depth.
          tenantId: budget.tenantId,
          budgetId: budget.id,
          category: aicpCategory,
          sortOrder,
          taxable: item.taxable,
          ...data,
        },
      });
    }

    // Return full budget
    const fullBudget = await prisma.projectBudget.findFirst({
      where: { id: budget.id },
      include: {
        lineItems: { orderBy: [{ category: "asc" }, { sortOrder: "asc" }] },
      },
    });

    try {
      await logActivity({
        type: "updated",
        description: "Imported budget",
        projectId: id,
        metadata: { estimateId: body.estimateId, itemCount: estimate.lineItems.length },
      });
    } catch (activityError) {
      logError({ route: "POST /api/production/projects/[id]/budget/import (activity)" }, activityError);
    }

    return NextResponse.json(fullBudget, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/budget/import" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
