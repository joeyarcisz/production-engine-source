import { NextResponse } from "next/server";
import { z } from "zod";

import { logActivity } from "@/lib/activity";
import {
  adminDateInputSchema,
  normalizeAdminDateInput,
} from "@/lib/admin-date-input";
import { assertRelationTenant, authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { dollarsToCents } from "@/lib/money";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  deleteVendorInvoice,
  getVendorInvoiceDetail,
  updateVendorInvoice,
} from "@/lib/vendor-invoice-detail";
import { zodMessage } from "@/lib/zod-message";

const UpdateSchema = z.object({
  invoiceDate: adminDateInputSchema.optional(),
  dueDate: adminDateInputSchema.nullable().optional(),
  amount: z.number().positive().optional(),
  notes: z.string().nullable().optional(),
  documentId: z.string().nullable().optional(),
  budgetLineItemId: z.string().nullable().optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

async function GETInner(_request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const invoice = await getVendorInvoiceDetail(id);
    if (!invoice) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(invoice);
  } catch (error) {
    logError({ route: "GET /api/vendor-invoices/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function PATCHInner(request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const parsed = UpdateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: zodMessage(parsed.error) },
        { status: 400 },
      );
    }
    const body = parsed.data;
    const deniedDocument = await assertRelationTenant(
      prisma.document,
      body.documentId,
    );
    if (deniedDocument) return deniedDocument;
    const deniedBudgetLine = await assertRelationTenant(
      prisma.budgetLineItem,
      body.budgetLineItemId,
    );
    if (deniedBudgetLine) return deniedBudgetLine;
    const result = await updateVendorInvoice(id, {
      ...(body.invoiceDate !== undefined
        ? { invoiceDate: normalizeAdminDateInput(body.invoiceDate)! }
        : {}),
      ...(body.dueDate !== undefined
        ? { dueDate: normalizeAdminDateInput(body.dueDate) }
        : {}),
      ...(body.amount !== undefined
        ? { amountCents: dollarsToCents(body.amount) }
        : {}),
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
      ...(body.documentId !== undefined ? { documentId: body.documentId } : {}),
      ...(body.budgetLineItemId !== undefined
        ? { budgetLineItemId: body.budgetLineItemId }
        : {}),
    });
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.outcome === "invalid_budget_line") {
      return NextResponse.json(
        { error: "That budget line isn't on this project." },
        { status: 400 },
      );
    }
    if (result.outcome === "payment_advanced") {
      return NextResponse.json(
        { error: "Invoice can only be edited when payment is pending" },
        { status: 409 },
      );
    }
    try {
      await logActivity({
        type: "updated",
        description: "Updated vendor invoice",
        projectId: result.projectId,
      });
    } catch (error) {
      logError({ route: "PATCH /api/vendor-invoices/[id] (activity)" }, error);
    }
    return NextResponse.json(result.invoice);
  } catch (error) {
    logError({ route: "PATCH /api/vendor-invoices/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETEInner(_request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest({ adminOnly: true });
  if (authError) return authError;
  const { id } = await params;
  try {
    const result = await deleteVendorInvoice(id);
    if (result.outcome === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (result.outcome === "payment_advanced") {
      return NextResponse.json(
        {
          error:
            "Cannot delete an invoice after payment has advanced past pending",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "DELETE /api/vendor-invoices/[id]" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
