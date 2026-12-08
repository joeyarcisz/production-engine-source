import { NextResponse } from "next/server";
import { DocumentStatus } from "@prisma/client";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { getClientInvoiceLedgerStatus } from "@/lib/client-invoice-ledger-status";
import { voidCommitmentLedgerEntry } from "@/lib/commitment-ledger";
import { syncCrewPaySupersession } from "@/lib/crew-pay-supersession";
import { logError } from "@/lib/logger";
import { SYNCING_FLAG, voidCrewBillInQB } from "@/lib/quickbooks-sync";
import { serializeDocument } from "@/lib/document-detail-shape";
import { zodMessage } from "@/lib/zod-message";
import { getProductionDocumentTemplate } from "@/lib/production-document-library";
import { normalizeProductionDocumentData, validateProductionDocumentData } from "@/lib/production-document-data";
import { producerMissingFieldList, producerRequiredFieldErrors } from "@/lib/document-signer-fields";
import type { FieldSchema } from "@/lib/document-types";

const patchSchema = z.object({
  status: z.nativeEnum(DocumentStatus).optional(),
  formData: z.record(z.string(), z.unknown()).optional(),
  recipientName: z.string().trim().nullable().optional(),
  recipientEmail: z.string().trim().email().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

type Context = { params: Promise<{ id: string }> };

async function GETInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const document = await prisma.document.findFirst({
    where: { id },
    include: {
      template: true,
      project: { select: { id: true, name: true } },
      person: { select: { id: true, displayName: true, primaryEmail: true } },
      signatures: true,
      crewInvoices: { include: { crewMember: true } },
    },
  });
  if (!document) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  // Billing status is derived from the revenue ledger, not the document row.
  // Without it the lifecycle panel opened at all zeros and told a producer an
  // invoice they had already issued and been paid for was "Not issued yet".
  const invoiceLedgerStatus =
    document.template.slug === "client-invoice"
      ? await getClientInvoiceLedgerStatus(document.id)
      : undefined;
  return NextResponse.json({
    ...serializeDocument(document),
    ...(invoiceLedgerStatus ? { invoiceLedgerStatus } : {}),
  });
}

async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  const existing = await prisma.document.findFirst({ where: { id }, select: { id: true, status: true, formData: true, template: { select: { slug: true, fieldSchema: true } } } });
  if (!existing) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  const starter = getProductionDocumentTemplate(existing.template.slug);
  if (starter) {
    // Editing content without an explicit completion action reopens the draft.
    if (parsed.data.formData && !parsed.data.status) parsed.data.status = "DRAFT";
    if (parsed.data.status && !["DRAFT", "COMPLETED"].includes(parsed.data.status)) {
      return NextResponse.json({ error: "Working documents can be saved as drafts or marked complete." }, { status: 400 });
    }
    const values = parsed.data.formData ?? existing.formData as Record<string, unknown>;
    const errors = validateProductionDocumentData(starter, values, (parsed.data.status ?? existing.status) === "COMPLETED");
    if (Object.keys(errors).length) return NextResponse.json({ error: "Check the document fields before saving.", errors }, { status: 400 });
    parsed.data.formData = normalizeProductionDocumentData(starter, values);
  } else if (parsed.data.formData) {
    // Same gate as create, run again on every edit: a save that blanks out
    // Rate on an already-shared crew deal memo must not slip past this route
    // just because it went in through PATCH instead of POST.
    const fieldSchema = (existing.template.fieldSchema ?? { sections: [] }) as unknown as FieldSchema;
    const missing = producerRequiredFieldErrors(fieldSchema, parsed.data.formData);
    if (Object.keys(missing).length) {
      return NextResponse.json(
        { error: `Fill in ${producerMissingFieldList(fieldSchema, missing)} before saving this document.`, fieldErrors: missing },
        { status: 400 },
      );
    }
  }
  if (parsed.data.formData && existing.template.slug === "client-invoice") {
    const rows = parsed.data.formData.lineItems;
    const valid = typeof rows === "string" || (Array.isArray(rows) && rows.length > 0 && rows.every((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) return false;
      const line = row as Record<string, unknown>;
      return typeof line.description === "string" && line.description.trim().length > 0 && typeof line.amount === "number" && Number.isFinite(line.amount) && line.amount > 0;
    }));
    if (!valid) return NextResponse.json({ error: "Client invoice requires valid positive line items" }, { status: 400 });
  }
  const { expiresAt, recipientEmail, ...rest } = parsed.data;
  const document = await prisma.document.update({
    where: { id },
    data: {
      ...rest,
      ...(recipientEmail !== undefined ? { recipientEmail: recipientEmail?.toLowerCase() ?? null } : {}),
      ...(expiresAt !== undefined ? { expiresAt: expiresAt ? new Date(expiresAt) : null } : {}),
      ...(parsed.data.status === "COMPLETED" ? { completedAt: new Date() } : {}),
      ...(starter && parsed.data.status === "DRAFT" ? { completedAt: null } : {}),
    },
    include: { template: true, signatures: true },
  });
  if (
    existing.template.slug === "client-invoice" &&
    (parsed.data.status === "CANCELLED" || parsed.data.status === "EXPIRED")
  ) {
    await prisma.revenueLedgerEntry.updateMany({
      where: {
        sourceType: "manual",
        sourceId: `document:${id}`,
        voidedAt: null,
      },
      data: {
        voidedAt: new Date(),
        voidReason: `Client invoice ${parsed.data.status.toLowerCase()}`,
      },
    });
  }
  return NextResponse.json(serializeDocument(document));
}

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const existing = await prisma.document.findFirst({
    where: { id },
    include: {
      template: { select: { slug: true } },
      signatures: { select: { id: true } },
      crewInvoices: { select: { id: true, qbBillId: true, crewMemberId: true } },
    },
  });
  if (!existing) return NextResponse.json({ error: "Document not found" }, { status: 404 });
  if (!["DRAFT", "SENT"].includes(existing.status)) {
    return NextResponse.json({ error: "Only draft or sent documents can be removed" }, { status: 409 });
  }
  const canDelete = existing.status === "DRAFT" && !existing.lastEmailSentAt && existing.signatures.length === 0 && existing.crewInvoices.every((invoice) => !invoice.qbBillId);
  if (existing.template.slug === "client-invoice") {
    await prisma.revenueLedgerEntry.updateMany({
      where: { sourceType: "manual", sourceId: `document:${id}`, voidedAt: null },
      data: {
        voidedAt: new Date(),
        voidReason: canDelete ? "Client invoice document deleted" : "Client invoice document cancelled",
      },
    });
  }
  if (canDelete) await prisma.document.delete({ where: { id } });
  else {
    await prisma.document.update({ where: { id }, data: { status: "CANCELLED" } });

    // Cancelling a crew-invoice document must not leave its cost committed in
    // the ledger or its bill live in QuickBooks. CrewInvoiceStatus has no
    // cancelled value, so Document.status (CANCELLED above) carries the
    // cancellation and the 1:1 CrewInvoice is reconciled here.
    const crewInvoice = existing.crewInvoices[0];
    if (crewInvoice?.id) {
      // Reverse the committed cost so the budget drops the actual. Idempotent:
      // a no-op when the invoice was never marked paid (no ledger row).
      await voidCommitmentLedgerEntry("crew_invoice", crewInvoice.id, "Crew invoice document cancelled");
      if (existing.projectId) {
        await syncCrewPaySupersession(existing.projectId, crewInvoice.crewMemberId);
      }

      // Delete the synced bill in QuickBooks so it does not linger as a live
      // payable. Best-effort: a QBO failure is logged, not fatal, and leaves
      // qbBillId set so a later retry can finish the void.
      if (crewInvoice.qbBillId && crewInvoice.qbBillId !== SYNCING_FLAG) {
        const qb = await voidCrewBillInQB(crewInvoice.qbBillId, crewInvoice.id);
        await prisma.crewInvoice.update({
          where: { id: crewInvoice.id },
          data: qb.success
            ? { qbBillId: null, qbBillSyncStatus: "voided", qbSyncError: null }
            : { qbBillSyncStatus: "void_error", qbSyncError: qb.error ?? "QB bill void failed" },
        });
        if (!qb.success) {
          logError(
            { route: "DELETE /api/documents/[id] (qb bill void)" },
            new Error(qb.error ?? "QB bill void failed"),
          );
        }
      }
    }
  }
  return NextResponse.json({ ok: true, deleted: canDelete, cancelled: !canDelete });
}

export const GET = withTenantRoute(GETInner);
export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
