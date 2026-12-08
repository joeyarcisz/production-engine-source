/**
 * Single purchase order (GLM Admin clone of
 * app/api/purchase-orders/[id]/route.ts).
 *
 * Donor semantics kept: edit only while `issued`, refuse to delete a PO that
 * has invoices, and 404 (never 403) when the row belongs to another tenant.
 * PE seam: requireAdminUser({ adminOnly: true }) + withTenantRoute instead of
 * the donor's cookie read, and money as integer cents rather than the donor's
 * float dollars.
 *
 * Two deliberate divergences from the donor, both because PE has a commitment
 * ledger the donor does not. See PATCH and DELETE.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser, assertProjectTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { writeCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { restoreCommitmentLedgerAfterPurchaseOrderDelete } from "@/lib/purchase-order-ledger";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";

const updateSchema = z.object({
  amountCents: z.number().int().positive().optional(),
  notes: z.string().nullable().optional(),
});

type Context = { params: Promise<{ id: string }> };

async function GET_inner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const po = await prisma.purchaseOrder.findFirst({
    where: { id, tenantId: auth.tenantId },
    include: {
      commitment: {
        include: { vendor: { select: { id: true, name: true, category: true } } },
      },
      project: { select: { id: true, name: true } },
      // PE's PurchaseOrder carries issuedByUserId as a bare column with no
      // relation (the donor joins AdminUser), so there is nothing to include.
      invoices: {
        orderBy: { invoiceDate: "desc" },
        include: { paymentStatuses: true },
      },
    },
  });
  if (!po) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(po);
}

async function PATCH_inner(request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const po = await prisma.purchaseOrder.findFirst({
    where: { id, tenantId: auth.tenantId },
    select: {
      id: true,
      projectId: true,
      status: true,
      number: true,
      amountCents: true,
      currency: true,
      commitment: { select: { vendor: { select: { name: true, category: true } } } },
    },
  });
  if (!po) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const ownershipError = await assertProjectTenant(po.projectId, auth.tenantId);
  if (ownershipError) return ownershipError;

  if (po.status !== "issued") {
    return NextResponse.json(
      { error: `Cannot edit PO in status ${po.status}` },
      { status: 409 },
    );
  }

  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
  }

  const data: { amountCents?: number; notes?: string | null } = {};
  if (parsed.data.amountCents !== undefined) data.amountCents = parsed.data.amountCents;
  if (parsed.data.notes !== undefined) data.notes = parsed.data.notes;

  // Divergence one. The donor's PATCH edits the amount and leaves the
  // committed ledger row written at issue time untouched, so committed cost
  // and EFC quietly disagree with the PO a producer is looking at.
  // writeCommitmentLedgerEntry upserts on
  // (tenantId, sourceType, sourceId, lifecycleStage), so re-writing the same
  // committed row with the new amount corrects it in place. Same transaction
  // as the update: the PO amount and the ledger it feeds move together or not
  // at all.
  const amountChanged =
    data.amountCents !== undefined && data.amountCents !== po.amountCents;

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.purchaseOrder.update({ where: { id }, data });
    if (amountChanged) {
      await writeCommitmentLedgerEntry(
        {
          projectId: po.projectId,
          sourceType: "purchase_order",
          sourceId: po.id,
          lifecycleStage: "committed",
          department: po.commitment.vendor.category,
          label: `${next.number}: PO to ${po.commitment.vendor.name}`,
          amountCents: next.amountCents,
          currency: next.currency,
        },
        tx,
      );
    }
    return next;
  });

  try {
    await logActivity({
      type: "updated",
      description: `Updated PO ${po.number}`,
      projectId: po.projectId,
      metadata: { action: "update_purchase_order", purchaseOrderId: po.id },
    });
  } catch (activityError) {
    logError({ route: "PATCH /api/purchase-orders/[id] (activity)" }, activityError);
  }

  return NextResponse.json(updated);
}

async function DELETE_inner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  const po = await prisma.purchaseOrder.findFirst({
    where: { id, tenantId: auth.tenantId },
    select: {
      id: true,
      number: true,
      projectId: true,
      commitmentId: true,
      commitment: {
        select: {
          id: true,
          projectId: true,
          status: true,
          description: true,
          rateCents: true,
          currency: true,
        },
      },
      _count: { select: { invoices: true } },
    },
  });
  if (!po) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const ownershipError = await assertProjectTenant(po.projectId, auth.tenantId);
  if (ownershipError) return ownershipError;

  if (po._count.invoices > 0) {
    return NextResponse.json(
      { error: "Cannot delete PO with invoices, cancel it instead" },
      { status: 409 },
    );
  }

  // Divergence two, and the reason this is a transaction rather than the
  // donor's bare delete.
  //
  // CommitmentLedgerEntry.purchaseOrderId is onDelete: Cascade, so deleting
  // the PO takes its own committed row with it. Issuing the PO also VOIDED
  // the commitment's own committed row (superseded by the PO). Delete the PO,
  // leave that void in place, and the vendor's committed cost falls to zero
  // while the commitment is still live: the money vanishes. So the
  // commitment's row comes back in the SAME transaction, guarded: see
  // lib/purchase-order-ledger.ts for the rule and why it is a separate module.
  const restoredCommitmentLedger = await prisma.$transaction(async (tx) => {
    await tx.purchaseOrder.delete({ where: { id } });
    return restoreCommitmentLedgerAfterPurchaseOrderDelete(
      {
        tenantId: auth.tenantId,
        commitment: po.commitment,
        purchaseOrderNumber: po.number,
      },
      tx,
    );
  });

  try {
    await logActivity({
      // ActivityType has no `deleted` member; `updated` is what every other
      // destructive PE route records.
      type: "updated",
      description: `Deleted PO ${po.number}`,
      projectId: po.projectId,
      metadata: { action: "delete_purchase_order", purchaseOrderId: po.id },
    });
  } catch (activityError) {
    logError({ route: "DELETE /api/purchase-orders/[id] (activity)" }, activityError);
  }

  return NextResponse.json({ ok: true, restoredCommitmentLedger });
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
export const DELETE = withTenantRoute(DELETE_inner);
