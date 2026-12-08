import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
// This used to be a private copy here, so the document read had no way to
// answer the same question and opened the panel at all zeros.
import {
  clientInvoiceLedgerSourceId,
  getClientInvoiceLedgerStatus,
} from "@/lib/client-invoice-ledger-status";
import { zodMessage } from "@/lib/zod-message";

const bodySchema = z.object({ action: z.enum(["mark_sent", "mark_paid", "mark_unpaid"]) });
type Context = { params: Promise<{ id: string }> };

function invoiceTotalCents(formData: unknown) {
  if (!formData || typeof formData !== "object" || Array.isArray(formData)) return 0;
  const rows = (formData as Record<string, unknown>).lineItems;
  if (!Array.isArray(rows)) return 0;
  // PE seam (C2): document line-item payloads use donor dollars; ledger stores cents.
  return rows.reduce((total, row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return total;
    const amount = (row as Record<string, unknown>).amount;
    return total + (typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount * 100) : 0);
  }, 0);
}

async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const parsed = bodySchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const { id } = await params;
  const document = await prisma.document.findFirst({
    where: { id },
    select: { id: true, status: true, projectId: true, formData: true, template: { select: { slug: true } } },
  });
  if (!document) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  if (document.template.slug !== "client-invoice") return NextResponse.json({ error: "This action only applies to client invoices" }, { status: 400 });
  if (!document.projectId) return NextResponse.json({ error: "Client invoice must belong to a project" }, { status: 409 });
  if (["CANCELLED", "EXPIRED"].includes(document.status)) return NextResponse.json({ error: `Cannot update a ${document.status.toLowerCase()} invoice` }, { status: 409 });
  const amountCents = invoiceTotalCents(document.formData);
  if (amountCents <= 0) return NextResponse.json({ error: "Invoice needs a positive line-item total" }, { status: 400 });
  const sourceId = clientInvoiceLedgerSourceId(document.id);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    if (parsed.data.action === "mark_unpaid") {
      await tx.revenueLedgerEntry.updateMany({
        where: { sourceType: "manual", sourceId, lifecycleStage: "paid", voidedAt: null },
        data: { voidedAt: now, voidReason: "Document invoice payment reversed" },
      });
      return;
    }
    const stages = parsed.data.action === "mark_paid" ? (["invoiced", "paid"] as const) : (["invoiced"] as const);
    for (const lifecycleStage of stages) {
      await tx.revenueLedgerEntry.upsert({
        where: { tenantId_sourceType_sourceId_lifecycleStage: { tenantId: auth.tenantId, sourceType: "manual", sourceId, lifecycleStage } },
        create: {
          tenantId: auth.tenantId,
          projectId: document.projectId!,
          sourceType: "manual",
          sourceId,
          lifecycleStage,
          category: "client_invoice_document",
          label: lifecycleStage === "paid" ? "Client invoice paid" : "Client invoice issued",
          amountCents,
          paidAt: lifecycleStage === "paid" ? now : null,
          metadata: { documentId: document.id },
        },
        update: { amountCents, paidAt: lifecycleStage === "paid" ? now : null, voidedAt: null, voidReason: null },
      });
    }
    if (document.status === "DRAFT") await tx.document.update({ where: { id }, data: { status: "SENT" } });
  });
  return NextResponse.json({ ok: true, status: await getClientInvoiceLedgerStatus(id) });
}

export const POST = withTenantRoute(POSTInner);
