import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { dollarsToCents } from "@/lib/money";
import type { Prisma } from "@prisma/client";
import { formatZodError } from "@/lib/validations";
import { voidCommitmentLedgerEntry, writeCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { flipHotCostApproval, HotCostApprovalConflictError } from "@/lib/shoot-approvals";
import { reconcileHotCostActuals } from "@/lib/hot-cost-settlement";
import { LABOR_HOT_COST_CATEGORIES } from "@/lib/hot-cost-match";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const UpdateSchema = z.object({
  label: z.string().min(1).optional(),
  amount: z.number().positive().optional(),
  notes: z.string().nullable().optional(),
  approved: z.boolean().optional(),
  /** "Not the same purchase": the hot cost keeps its own actual. */
  keepOwnActual: z.boolean().optional(),
  /** The crew bill a labor hot cost is paid on, or null for none yet. */
  paidOnCrewInvoiceId: z.string().min(1).nullable().optional(),
});

/**
 * PE seam (C2): the wire format stays donor-verbatim (`amount` in dollars);
 * the twin column is integer cents. Convert exactly once at this boundary.
 */
function toWire<T extends { amountCents: number }>(entry: T) {
  const { amountCents, ...rest } = entry;
  return { ...rest, amount: amountCents / 100 };
}

async function withApprovedByUser<
  T extends { approvedByUserId: string | null },
>(entry: T) {
  const approvedByUser = entry.approvedByUserId
    ? await prisma.authUser.findUnique({
        where: { id: entry.approvedByUserId },
        select: { id: true, name: true },
      })
    : null;
  return { ...entry, approvedByUser };
}

async function GET_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const entry = await prisma.hotCostEntry.findFirst({
      where: { id },
      include: {
        dpr: { select: { id: true, shootDate: true, status: true } },
        commitmentLedgerEntries: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    if (!entry) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(toWire(await withApprovedByUser(entry)));
  } catch (error) {
    logError({ route: "GET /api/shoot/hot-costs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCH_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: session from the request cookie (donor admin-token cookie dance removed).
  const session = await getSessionUserFromRequest();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  try {
    const existing = await prisma.hotCostEntry.findFirst({
      where: { id },
      select: {
        id: true, approved: true, projectId: true, label: true, category: true,
        amountCents: true, department: true, currency: true, occurredAt: true,
      },
    });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const closedError = await refuseIfProjectClosed(
      existing.projectId,
      "approve a hot cost",
    );
    if (closedError) return closedError;

    const body = UpdateSchema.parse(await request.json());
    if (body.paidOnCrewInvoiceId) {
      if (!LABOR_HOT_COST_CATEGORIES.includes(existing.category)) {
        return NextResponse.json({ error: "Only overtime, a meal penalty or an extra day player is paid on a crew bill." }, { status: 400 });
      }
      const bill = await prisma.crewInvoice.findFirst({
        where: { id: body.paidOnCrewInvoiceId, document: { projectId: existing.projectId } },
        select: { id: true },
      });
      if (!bill) return NextResponse.json({ error: "That crew bill is not on this project." }, { status: 400 });
    }

    const data: Prisma.HotCostEntryUpdateInput = {};
    if (body.label !== undefined) data.label = body.label;
    // PE seam (C2): donor dollars -> integer cents, exactly once.
    if (body.amount !== undefined) data.amountCents = dollarsToCents(body.amount);
    if (body.notes !== undefined) data.notes = body.notes;
    if (body.paidOnCrewInvoiceId !== undefined) data.paidOnCrewInvoiceId = body.paidOnCrewInvoiceId;
    if (body.keepOwnActual !== undefined) {
      data.keepOwnActual = body.keepOwnActual;
      if (body.keepOwnActual) {
        data.settledByReceiptId = null;
        data.settledByTransactionId = null;
      }
    }

    // The approval flip is NOT folded into `data`. It is a compare-and-set
    // inside the transaction (see lib/shoot-approvals.ts) so two producers
    // approving the same cost at once do not both succeed, with the second
    // silently overwriting approvedByUserId. The loser gets a 409 naming the
    // situation, not a stack trace and not a false success.
    const approvalFlip =
      body.approved !== undefined && body.approved !== existing.approved;

    const updated = await prisma.$transaction(async (tx) => {
      if (approvalFlip) {
        await flipHotCostApproval(tx, {
          id,
          from: existing.approved,
          to: body.approved!,
          userId: session.id,
        });
      }
      const row = await tx.hotCostEntry.update({
        where: { id },
        data,
        include: { dpr: { select: { id: true, shootDate: true, status: true } } },
      });
      await writeCommitmentLedgerEntry({
        projectId: existing.projectId,
        sourceType: "hot_cost",
        sourceId: id,
        lifecycleStage: "committed",
        department: row.department,
        label: row.label,
        amountCents: row.amountCents,
        currency: row.currency,
        occurredAt: row.occurredAt,
      }, tx);
      return row;
    });

    await settleProjectHotCosts(existing.projectId, "PATCH");

    try {
      await logActivity({
        type: "updated",
        description: `Updated hot cost: ${updated.label}`,
        projectId: existing.projectId,
        metadata: { action: "update_hot_cost", hotCostId: id },
      });
    } catch (actErr) {
      logError({ route: "PATCH /api/shoot/hot-costs/[id] (activity)" }, actErr);
    }

    return NextResponse.json(toWire(await withApprovedByUser(updated)));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    if (error instanceof HotCostApprovalConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    logError({ route: "PATCH /api/shoot/hot-costs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/**
 * DELETE is a documented hard exception to additive-only ledger doctrine.
 *
 * This is the donor's documented hard-delete exception. The paired ledger row
 * is voided before the source cascade removes it, so no stale commitment can
 * survive a successfully deleted hot cost.
 */
async function DELETE_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const { id } = await params;
  try {
    const existing = await prisma.hotCostEntry.findFirst({
      where: { id },
      select: { id: true, projectId: true, label: true },
    });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const closedError = await refuseIfProjectClosed(
      existing.projectId,
      "delete a hot cost",
    );
    if (closedError) return closedError;

    await prisma.$transaction(async (tx) => {
      await voidCommitmentLedgerEntry("hot_cost", id, "Hot cost deleted", tx);
      await tx.hotCostEntry.delete({ where: { id } });
    });

    await settleProjectHotCosts(existing.projectId, "DELETE");

    try {
      await logActivity({
        type: "updated",
        description: `Deleted hot cost: ${existing.label}`,
        projectId: existing.projectId,
        metadata: { action: "delete_hot_cost", hotCostId: id },
      });
    } catch (actErr) {
      logError({ route: "DELETE /api/shoot/hot-costs/[id] (activity)" }, actErr);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/shoot/hot-costs/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/**
 * A wrapped day's hot costs are on the books; an edit, an approval flip or a
 * delete brings their actuals back in line. The hot cost write has already
 * committed, so a failure here is logged, not turned into a 500.
 */
async function settleProjectHotCosts(projectId: string, method: string) {
  try {
    await reconcileHotCostActuals(projectId);
  } catch (error) {
    logError({ route: `${method} /api/shoot/hot-costs/[id] (actuals)` }, error);
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
