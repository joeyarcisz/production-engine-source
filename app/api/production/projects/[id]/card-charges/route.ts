import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireTenant } from "@/lib/tenant-context";
import { zodMessage } from "@/lib/zod-message";
import { bankMoneyErrorResponse, clearNoReceipt, recordNoReceipt, setSpendDisposition } from "@/lib/plaid-finance-db";

/**
 * On set's other answers for a card charge with no receipt (OnSetNoReceipt):
 * a note saying why there is none, which puts the charge on this job's books
 * if it was not there, or "personal, not the job's". The Budget tab's Bank
 * activity panel takes a note off again. Both pages are `production` and show
 * bank charges only to members holding `financials`, so, like the receipt
 * route's bank link, this refuses anyone without it.
 */
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("no-receipt"),
    transactionId: z.string().trim().min(1).max(200),
    budgetLineItemId: z.string().trim().min(1).max(200).nullable().optional(),
    note: z.string().trim().min(1, "Say what it was for and why there is no receipt").max(500),
  }),
  z.object({ action: z.literal("personal"), transactionId: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("clear-no-receipt"), transactionId: z.string().trim().min(1).max(200) }),
]);

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  const context = requireTenant();
  if (!(context.sections?.includes("financials") ?? false)) {
    return NextResponse.json({ error: "Sorting card charges needs access to Money." }, { status: 403 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const body = parsed.data;
  const userId = context.userId;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { id: projectId } = await params;
    const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    if (body.action === "clear-no-receipt") {
      // Only a charge on this job's books: another job's note is not this page's to take off.
      const review = await prisma.plaidTransactionReview.findFirst({
        where: { transactionId: body.transactionId, projectId: project.id },
        select: { id: true },
      });
      if (!review) return NextResponse.json({ error: "That charge is not on this job's books." }, { status: 404 });
      await clearNoReceipt(body.transactionId);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "personal") {
      const coded = await prisma.plaidTransactionReview.findFirst({
        where: { transactionId: body.transactionId, projectId: { not: null } },
        select: { projectId: true },
      });
      if (coded && coded.projectId !== project.id) {
        return NextResponse.json({ error: "That charge is on another job's books." }, { status: 409 });
      }
      return NextResponse.json(await setSpendDisposition({ transactionIds: [body.transactionId], disposition: "personal", userId }));
    }
    if (body.budgetLineItemId) {
      const lineDenied = await assertRelationTenant(prisma.budgetLineItem, body.budgetLineItemId);
      if (lineDenied) return lineDenied;
    }
    return NextResponse.json(
      await recordNoReceipt({
        transactionId: body.transactionId,
        projectId: project.id,
        budgetLineItemId: body.budgetLineItemId ?? null,
        note: body.note,
        userId,
      }),
    );
  } catch (error) {
    return bankMoneyErrorResponse(error, "POST /api/production/projects/[id]/card-charges", "The card charge could not be updated");
  }
}

export const POST = withTenantRoute(POST_inner);
export const runtime = "nodejs";
