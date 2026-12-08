import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { zodMessage } from "@/lib/zod-message";
import {
  refreshReceiptActualizationSummary,
  syncReceiptActualization,
} from "@/lib/receipt-actualization";
import { autoLinkReceipt, linkReceiptToCharge, PlaidFinanceError } from "@/lib/plaid-finance-db";
import { reconcileHotCostActuals } from "@/lib/hot-cost-settlement";
import { linkedUploadPathname } from "@/lib/private-blob-paths";

const createSchema = z.object({
  description: z.string().trim().min(1).max(500),
  amountCents: z.number().int().positive().max(2_147_483_647),
  category: z.string().trim().max(100).nullable().optional(),
  vendorName: z.string().trim().max(200).nullable().optional(),
  incurredAt: z.string().datetime({ offset: true }).nullable().optional(),
  // An https URL, or the same-origin link a receipt upload returns
  // (/api/uploads/file/links/..., lib/private-blob-paths.ts).
  receiptUrl: z
    .string()
    .max(5000)
    .refine((value) => linkedUploadPathname(value) !== null || z.string().url().safeParse(value).success, "Invalid url")
    .nullable()
    .optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
  markupPercent: z.number().finite().min(0).max(1000).nullable().optional(),
  // Receipt capture: the budget line this expense is coded to, and the raw
  // AI extraction it was drafted from (kept for audit regardless of what the
  // producer edited before saving). Both optional: the form still works with
  // neither, exactly as it did before receipt capture existed.
  budgetLineItemId: z.string().trim().min(1).max(200).nullable().optional(),
  aiExtracted: z.unknown().optional(),
  // The card charge this receipt is, when it was snapped from that charge's
  // row. Bank data is `financials`, so only a member holding that section may
  // name one; without it the receipt is matched to a charge on its own.
  bankTransactionId: z.string().trim().min(1).max(200).nullable().optional(),
  // Who paid out of pocket, when it was not the company's card or cash: a
  // crew row on this job, or a name as written. The job owes it back to them.
  paidByProjectCrewId: z.string().trim().min(1).max(200).nullable().optional(),
  paidByName: z.string().trim().max(200).nullable().optional(),
});

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const reimbursables = await prisma.reimbursableExpense.findMany({
      where: { projectId: id, deletedAt: null },
      orderBy: [{ incurredAt: "asc" }, { createdAt: "asc" }],
      include: {
        invoicedClientInvoice: {
          select: { id: true, number: true, status: true },
        },
      },
    });
    return NextResponse.json({ reimbursables });
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/reimbursables" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id: projectId } = await params;
    const body = createSchema.parse(await request.json());
    const context = requireTenant();
    if (body.bankTransactionId && !(context.sections?.includes("financials") ?? false)) {
      return NextResponse.json({ error: "Linking a receipt to a bank charge needs access to Money." }, { status: 403 });
    }
    const project = await prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { id: true, contactId: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    // Layer C, H5: budgetLineItemId is a client-supplied relation FK, so it
    // must be tenant-checked before it reaches a write. assertRelationTenant
    // only proves the line belongs to THIS tenant; a budget line from
    // another project in the same tenant would still pass that check, so a
    // second, project-scoped lookup confirms it belongs to THIS project.
    const budgetLineItemId = body.budgetLineItemId || null;
    const deniedBudgetLine = await assertRelationTenant(prisma.budgetLineItem, budgetLineItemId);
    if (deniedBudgetLine) return deniedBudgetLine;
    if (budgetLineItemId) {
      const line = await prisma.budgetLineItem.findFirst({
        where: { id: budgetLineItemId, budget: { projectId } },
        select: { id: true },
      });
      if (!line) {
        return NextResponse.json(
          { error: "That budget line does not belong to this project." },
          { status: 400 },
        );
      }
    }

    let paidByName = body.paidByName?.trim() || null;
    const paidByProjectCrewId = body.paidByProjectCrewId || null;
    if (paidByProjectCrewId) {
      const crew = await prisma.projectCrew.findFirst({
        where: { id: paidByProjectCrewId, projectId },
        select: { name: true },
      });
      if (!crew) {
        return NextResponse.json({ error: "That crew member is not on this job." }, { status: 400 });
      }
      paidByName = crew.name;
    }
    if (paidByName && body.bankTransactionId) {
      return NextResponse.json(
        { error: "A receipt paid out of pocket has no company card charge to link." },
        { status: 400 },
      );
    }

    if (body.bankTransactionId) {
      const charge = await prisma.plaidTransaction.findFirst({
        where: { transactionId: body.bankTransactionId, removedAt: null },
        select: { amount: true },
      });
      if (!charge) {
        return NextResponse.json({ error: "That card charge is no longer in the bank feed." }, { status: 404 });
      }
      const chargeCents = Math.round(charge.amount.toNumber() * 100);
      if (chargeCents !== body.amountCents) {
        return NextResponse.json(
          {
            error: `The card charge was $${(chargeCents / 100).toFixed(2)}. Use that amount so the books match the bank.`,
          },
          { status: 400 },
        );
      }
    }

    const reimbursable = await prisma.$transaction(async (prisma) => {
      const created = await prisma.reimbursableExpense.create({
        data: {
          tenantId: context.tenantId,
          projectId,
          description: body.description,
          amountCents: body.amountCents,
          category: body.category || null,
          vendorName: body.vendorName || null,
          incurredAt: body.incurredAt ? new Date(body.incurredAt) : null,
          receiptUrl: body.receiptUrl || null,
          notes: body.notes || null,
          markupPercent: body.markupPercent ?? null,
          budgetLineItemId,
          paidByName,
          paidByProjectCrewId,
          aiExtracted:
            body.aiExtracted === undefined
              ? undefined
              : body.aiExtracted === null
                ? Prisma.JsonNull
                : (body.aiExtracted as Prisma.InputJsonValue),
          createdByUserId: context.userId || null,
        },
      });
      await syncReceiptActualization(prisma, {
        tenantId: context.tenantId,
        reimbursableExpenseId: created.id,
      });
      return created;
    });

    try {
      await refreshReceiptActualizationSummary(
        context.tenantId,
        budgetLineItemId ? { outcome: "synced", projectId } : { outcome: "removed", projectId },
      );
    } catch (refreshError) {
      // The receipt is booked either way; a failed summary refresh is a
      // stale cached rollup, not a lost write. Logged, never swallowed
      // silently, and never turned into a 500 for a write that succeeded.
      logError(
        { route: "POST /api/production/projects/[id]/reimbursables" },
        refreshError,
      );
    }

    // One purchase, one actual: tie the receipt to its card charge, so the
    // charge does not also land in the bank inbox or on the books twice.
    let bankTransactionId: string | null = null;
    let warning: string | null = null;
    if (body.bankTransactionId) {
      try {
        await linkReceiptToCharge({
          transactionId: body.bankTransactionId,
          reimbursableExpenseId: reimbursable.id,
          userId: context.userId || null,
          requireSameAmount: true,
        });
        bankTransactionId = body.bankTransactionId;
      } catch (linkError) {
        // The receipt is saved; say plainly that the charge link was not made.
        if (!(linkError instanceof PlaidFinanceError)) {
          logError({ route: "POST /api/production/projects/[id]/reimbursables (bank link)" }, linkError);
        }
        warning = `Receipt saved, but it was not linked to the card charge: ${
          linkError instanceof PlaidFinanceError ? linkError.message : "the link failed"
        }`;
      }
    } else if (!paidByName) {
      // Out of pocket means no company charge exists, so none is looked for.
      try {
        bankTransactionId = await autoLinkReceipt(reimbursable.id, context.userId || null);
      } catch (linkError) {
        // A missed automatic match leaves the charge as a suggestion in the
        // bank inbox; the receipt itself is saved. Logged, not surfaced.
        logError({ route: "POST /api/production/projects/[id]/reimbursables (auto link)" }, linkError);
      }
    }

    // A shoot-day hot cost for this purchase stops booking its own actual.
    try {
      await reconcileHotCostActuals(projectId);
    } catch (settleError) {
      logError({ route: "POST /api/production/projects/[id]/reimbursables (hot costs)" }, settleError);
    }

    await logActivity({
      type: "note",
      description: `Recorded reimbursable expense: ${reimbursable.description} ($${(reimbursable.amountCents / 100).toFixed(2)})`,
      projectId,
      contactId: project.contactId ?? undefined,
      metadata: {
        reimbursableId: reimbursable.id,
        amountCents: reimbursable.amountCents,
      },
    });

    return NextResponse.json({ reimbursable, bankTransactionId, warning }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: zodMessage(error, "Invalid reimbursable expense") },
        { status: 400 },
      );
    }
    logError({ route: "POST /api/production/projects/[id]/reimbursables" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
