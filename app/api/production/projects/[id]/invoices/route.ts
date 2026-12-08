import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  generateClientInvoiceNumberInTx,
  invoiceLineCreateData,
  recomputeInvoiceTotals,
} from "@/lib/client-invoice";
import {
  summarizeInvoicePayments,
  toPublicClientInvoicePayment,
} from "@/lib/client-invoice-payment";
import { reconcileRevenueLedgerEntry } from "@/lib/revenue-ledger";
import { zodMessage } from "@/lib/zod-message";

const schema = z.object({
  contactId: z.string().min(1),
  currency: z.string().length(3).optional(),
  dueAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(10_000).nullable().optional(),
  memo: z.string().max(10_000).nullable().optional(),
  lineItems: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(500),
        quantity: z.number().positive(),
        unitAmountCents: z.number().int(),
        taxable: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(100),
});

async function GETInner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const project = await prisma.project.findFirst({
    where: { id, deletedAt: null },
    select: { id: true },
  });
  if (!project)
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  const invoices = await prisma.clientInvoice.findMany({
    where: { projectId: id },
    include: {
      lineItems: { orderBy: { sortOrder: "asc" } },
      payments: { orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }] },
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(
    invoices.map((invoice) => ({
      ...invoice,
      payments: invoice.payments.map(toPublicClientInvoicePayment),
      paymentSummary: summarizeInvoicePayments(invoice.totalCents, invoice.payments),
    })),
  );
}

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const [project, contact, config] = await Promise.all([
    prisma.project.findFirst({
      where: { id, deletedAt: null },
      select: { id: true },
    }),
    prisma.contact.findFirst({
      where: { id: parsed.data.contactId, deletedAt: null },
      select: { id: true },
    }),
    prisma.tenantConfig.findFirst({
      select: { documentNumberPrefix: true, currency: true, salesTaxBps: true },
    }),
  ]);
  if (!project)
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  if (!contact)
    return NextResponse.json({ error: "Contact not found" }, { status: 400 });
  const totals = recomputeInvoiceTotals(
    parsed.data.lineItems,
    config?.salesTaxBps ?? 0,
  );
  try {
    const invoice = await prisma.$transaction(async (tx) => {
      const number = await generateClientInvoiceNumberInTx(
        tx,
        auth.tenantId,
        config?.documentNumberPrefix || "INV",
      );
      const created = await tx.clientInvoice.create({
        data: {
          tenantId: auth.tenantId,
          number,
          projectId: id,
          contactId: contact.id,
          subtotalCents: totals.subtotalCents,
          taxCents: totals.taxCents,
          totalCents: totals.totalCents,
          currency: parsed.data.currency ?? config?.currency ?? "USD",
          dueAt: parsed.data.dueAt ? new Date(parsed.data.dueAt) : null,
          notes: parsed.data.notes,
          memo: parsed.data.memo,
          lineItems: {
            create: invoiceLineCreateData(auth.tenantId, totals.items),
          },
        },
        include: { lineItems: true },
      });
      await reconcileRevenueLedgerEntry(
        {
          projectId: id,
          sourceType: "client_invoice",
          sourceId: created.id,
          lifecycleStage: "expected",
          label: `Client invoice ${created.number}`,
          amountCents: created.totalCents,
          currency: created.currency,
          expectedAt: created.dueAt,
        },
        "Invoice draft refreshed",
        tx,
      );
      return created;
    });
    return NextResponse.json(invoice, { status: 201 });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Invoice number collision; retry creation" },
        { status: 409 },
      );
    }
    throw error;
  }
}
export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
