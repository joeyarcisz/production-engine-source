import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { allocatePurchaseOrderNumberInTx } from "@/lib/po-number";
import {
  voidCommitmentLedgerEntry,
  writeCommitmentLedgerEntry,
} from "@/lib/commitment-ledger";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatZodError } from "@/lib/validations";

const createSchema = z.object({
  commitmentId: z.string().min(1),
  amountCents: z.number().int().positive(),
  currency: z.string().length(3).optional(),
  notes: z.string().trim().max(2000).optional(),
});

async function POST_inner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const body = createSchema.parse(await request.json());

    // H5 pre-flight: commitmentId is a client-supplied relation FK reaching
    // a write. This findFirst is auto-scoped to the caller's tenant by the
    // Prisma extension (lib/tenant-scope.ts), so a foreign-tenant id simply
    // returns no row instead of letting a cross-tenant commitmentId attach.
    const commitment = await prisma.vendorCommitment.findFirst({
      where: { id: body.commitmentId },
      select: {
        id: true,
        projectId: true,
        status: true,
        vendor: { select: { name: true, category: true } },
      },
    });
    if (!commitment) {
      return NextResponse.json(
        { error: "Commitment not found" },
        { status: 404 },
      );
    }
    if (commitment.status === "cancelled") {
      return NextResponse.json(
        { error: "Cannot issue a PO against a cancelled commitment" },
        { status: 409 },
      );
    }

    // Atomic: allocate the number, create the PO, supersede the commitment's
    // own "committed" ledger row (it is now formalized by the PO), and write
    // the PO's own committed row, all in one transaction. Skipping the void
    // would leave both the commitment's and the PO's committed rows live, and
    // commitmentTotals() sums across sourceType, so the same vendor spend
    // would be double-counted against the project's committed cost.
    //
    // The allocation belongs INSIDE this transaction, not before it: it takes
    // a transaction-scoped advisory lock, which releases the moment the
    // transaction ends. Allocating outside and inserting here would hold no
    // lock at the only moment that matters. See lib/po-number.ts.
    const po = await prisma.$transaction(async (tx) => {
      const number = await allocatePurchaseOrderNumberInTx(
        tx,
        auth.tenantId,
        commitment.projectId,
      );
      const created = await tx.purchaseOrder.create({
        data: {
          tenantId: auth.tenantId,
          commitmentId: commitment.id,
          projectId: commitment.projectId,
          number,
          amountCents: body.amountCents,
          currency: body.currency ?? "USD",
          issuedByUserId: auth.id,
          notes: body.notes ?? null,
        },
      });
      await voidCommitmentLedgerEntry(
        "vendor_commitment",
        commitment.id,
        `Superseded by PO ${number}`,
        tx,
      );
      await writeCommitmentLedgerEntry(
        {
          projectId: commitment.projectId,
          sourceType: "purchase_order",
          sourceId: created.id,
          lifecycleStage: "committed",
          department: commitment.vendor.category,
          label: `${created.number}: PO to ${commitment.vendor.name}`,
          amountCents: created.amountCents,
          currency: created.currency,
        },
        tx,
      );
      return created;
    });

    try {
      await logActivity({
        type: "created",
        description: `Issued PO ${po.number} to ${commitment.vendor.name}`,
        projectId: commitment.projectId,
        metadata: { action: "issue_purchase_order", purchaseOrderId: po.id },
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/purchase-orders (activity)" },
        activityError,
      );
    }

    return NextResponse.json(po, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: formatZodError(error) },
        { status: 400 },
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "PO number collision, please retry" },
        { status: 409 },
      );
    }
    logError({ route: "POST /api/purchase-orders" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(request: Request) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const commitmentId = url.searchParams.get("commitmentId") ?? undefined;

  const orders = await prisma.purchaseOrder.findMany({
    where: {
      ...(projectId ? { projectId } : {}),
      ...(commitmentId ? { commitmentId } : {}),
    },
    include: {
      commitment: { include: { vendor: { select: { id: true, name: true } } } },
      project: { select: { id: true, name: true } },
      _count: { select: { invoices: true } },
    },
    orderBy: { issuedAt: "desc" },
    take: 100,
  });
  return NextResponse.json(orders);
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
