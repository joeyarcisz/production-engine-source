import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { reconcileCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { zodMessage } from "@/lib/zod-message";
const schema = z.object({
  purchaseOrderId: z.string().min(1),
  invoiceNumber: z.string().trim().min(1),
  invoiceDate: z.string().datetime(),
  dueDate: z.string().datetime().nullable().optional(),
  amountCents: z.number().int().positive(),
  currency: z.string().length(3).optional(),
  notes: z.string().nullable().optional(),
  budgetLineItemId: z.string().nullable().optional(),
});
async function GETInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const u = new URL(request.url);
  const rows = await prisma.vendorInvoice.findMany({
    where: {
      ...(u.searchParams.get("purchaseOrderId")
        ? { purchaseOrderId: u.searchParams.get("purchaseOrderId")! }
        : {}),
      ...(u.searchParams.get("vendorId")
        ? { vendorId: u.searchParams.get("vendorId")! }
        : {}),
    },
    include: {
      purchaseOrder: {
        include: { project: { select: { id: true, name: true } } },
      },
      paymentStatuses: true,
    },
    orderBy: { invoiceDate: "desc" },
    take: 200,
  });
  return NextResponse.json(rows);
}
async function POSTInner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const po = await prisma.purchaseOrder.findFirst({
    where: { id: parsed.data.purchaseOrderId },
    include: { commitment: { select: { vendorId: true } } },
  });
  if (!po)
    return NextResponse.json(
      { error: "Purchase order not found" },
      { status: 404 },
    );
  if (["cancelled", "fully_invoiced"].includes(po.status))
    return NextResponse.json(
      { error: `Cannot invoice a ${po.status} purchase order` },
      { status: 409 },
    );
  if (parsed.data.budgetLineItemId) {
    const line = await prisma.budgetLineItem.findFirst({
      where: { id: parsed.data.budgetLineItemId, tenantId: auth.tenantId },
      select: { budget: { select: { projectId: true } } },
    });
    if (!line || line.budget.projectId !== po.projectId)
      return NextResponse.json(
        { error: "That budget line isn't on this project." },
        { status: 400 },
      );
  }
  try {
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.vendorInvoice.create({
        data: {
          tenantId: auth.tenantId,
          purchaseOrderId: po.id,
          vendorId: po.commitment.vendorId,
          invoiceNumber: parsed.data.invoiceNumber,
          invoiceDate: new Date(parsed.data.invoiceDate),
          dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null,
          amountCents: parsed.data.amountCents,
          currency: parsed.data.currency ?? po.currency,
          notes: parsed.data.notes,
          budgetLineItemId: parsed.data.budgetLineItemId ?? null,
        },
      });
      await tx.vendorPaymentStatus.create({
        data: { tenantId: auth.tenantId, vendorInvoiceId: created.id },
      });
      const aggregate = await tx.vendorInvoice.aggregate({
        where: { purchaseOrderId: po.id },
        _sum: { amountCents: true },
      });
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status:
            (aggregate._sum.amountCents ?? 0) >= po.amountCents
              ? "fully_invoiced"
              : "partially_invoiced",
        },
      });
      await reconcileCommitmentLedgerEntry(
        {
          projectId: po.projectId,
          sourceType: "vendor_invoice",
          sourceId: created.id,
          lifecycleStage: "invoiced",
          label: `Vendor invoice ${created.invoiceNumber}`,
          amountCents: created.amountCents,
          currency: created.currency,
          dueDate: created.dueDate,
        },
        "Vendor invoice created",
        tx,
      );
      return created;
    });
    return NextResponse.json(row, { status: 201 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      return NextResponse.json(
        { error: "Invoice number already exists for this purchase order" },
        { status: 409 },
      );
    throw error;
  }
}
export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
