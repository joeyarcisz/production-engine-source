import { NextResponse } from "next/server";
import { z } from "zod";
import { assertRelationTenants, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { zodMessage } from "@/lib/zod-message";
import {
  bankMoneyErrorResponse,
  codeSpend,
  linkReceiptToCharge,
  listUncodedSpend,
  setSpendDisposition,
  unlinkReceipt,
} from "@/lib/plaid-finance-db";

/**
 * The Uncoded bank spend inbox. GET lists outgoing bank transactions nobody
 * has dealt with, with their suggestions; `?budgetLinesFor=<projectId>` lists
 * that project's budget lines for the picker. POST codes, marks personal,
 * ignores, or returns transactions to the inbox, one or many at a time, and
 * links a charge to the receipt it is (or undoes that link).
 */
async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const projectId = new URL(request.url).searchParams.get("budgetLinesFor");
  try {
    if (projectId) {
      const lines = await prisma.budgetLineItem.findMany({
        where: { budget: { projectId } },
        orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
        select: { id: true, category: true, description: true },
      });
      return NextResponse.json({ lines });
    }
    return NextResponse.json(await listUncodedSpend());
  } catch (error) {
    return bankMoneyErrorResponse(error, "GET /api/finance/bank/spend", "Bank spend could not be loaded");
  }
}

const ids = z.array(z.string().trim().min(1).max(200)).min(1, "Pick at least one transaction").max(200);
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("code"),
    transactionIds: ids,
    projectId: z.string().trim().min(1, "Pick a project"),
    budgetLineItemId: z.string().trim().min(1).nullable().optional(),
  }),
  z.object({ action: z.literal("personal"), transactionIds: ids }),
  z.object({ action: z.literal("ignore"), transactionIds: ids }),
  z.object({ action: z.literal("uncode"), transactionIds: ids }),
  z.object({
    action: z.literal("link-receipt"),
    transactionIds: z.array(z.string().trim().min(1).max(200)).length(1, "A receipt is one card charge"),
    reimbursableExpenseId: z.string().trim().min(1).max(200),
  }),
  z.object({
    action: z.literal("unlink-receipt"),
    transactionIds: z.array(z.string().trim().min(1).max(200)).length(1, "Unlink one charge at a time"),
  }),
]);

async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const body = parsed.data;
  try {
    if (body.action === "code") {
      const denied = await assertRelationTenants([
        [prisma.project, body.projectId],
        [prisma.budgetLineItem, body.budgetLineItemId ?? null],
      ]);
      if (denied) return denied;
      return NextResponse.json(
        await codeSpend({
          transactionIds: body.transactionIds,
          projectId: body.projectId,
          budgetLineItemId: body.budgetLineItemId ?? null,
          userId: auth.id,
        }),
      );
    }
    if (body.action === "link-receipt") {
      const denied = await assertRelationTenants([[prisma.reimbursableExpense, body.reimbursableExpenseId]]);
      if (denied) return denied;
      return NextResponse.json(
        await linkReceiptToCharge({
          transactionId: body.transactionIds[0],
          reimbursableExpenseId: body.reimbursableExpenseId,
          userId: auth.id,
        }),
      );
    }
    if (body.action === "unlink-receipt") {
      await unlinkReceipt(body.transactionIds[0]);
      return NextResponse.json({ ok: true });
    }
    const disposition = body.action === "personal" ? "personal" : body.action === "ignore" ? "ignored" : null;
    return NextResponse.json(await setSpendDisposition({ transactionIds: body.transactionIds, disposition, userId: auth.id }));
  } catch (error) {
    return bankMoneyErrorResponse(error, "POST /api/finance/bank/spend", "The bank spend could not be updated");
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
