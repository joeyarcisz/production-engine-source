import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveDocumentToken } from "@/lib/public-tokens";
import { getPublicDocumentAccess } from "@/lib/public-document-access";
import {
  acceptSignerFields,
  producerMissingFieldList,
  producerRequiredFieldErrors,
  signerRequiredFieldErrors,
} from "@/lib/document-signer-fields";
import type { FieldSchema } from "@/lib/document-types";
import {
  crewPaymentDetailsFromAnswer,
  isQuickBooksCrewPaymentMethod,
} from "@/lib/quickbooks-payment-methods";
import { syncCrewInvoiceToQB } from "@/lib/quickbooks-sync";
import { bookRosterLineForSignedDealMemo } from "@/lib/project-crew-deal-memo";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { logError } from "@/lib/logger";

class SignatureConflict extends Error {}

function gone(reason: "expired" | "cancelled") {
  return NextResponse.json(
    { error: reason === "expired" ? "This document has expired" : "This document has been cancelled" },
    { status: 410 },
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const rateCheck = await rateLimitGuard(RATE_LIMITS.signature);
  if (rateCheck.blocked) return rateCheck.response;

  const { token } = await params;
  const resolved = await resolveDocumentToken(token);
  if (!resolved) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  try {
    return await withTenant({ tenantId: resolved.tenantId }, async () => {
      const body = (await request.json().catch(() => ({}))) as {
        name?: unknown;
        formData?: unknown;
      };
      const signerName = typeof body.name === "string" ? body.name.trim() : "";
      if (signerName.length < 2 || signerName.length > 200) {
        return NextResponse.json({ error: "Please enter your full name" }, { status: 400 });
      }

      const document = await prisma.document.findFirst({
        where: { id: resolved.documentId },
        include: {
          template: {
            select: { slug: true, isExternal: true, requiresSignature: true, fieldSchema: true },
          },
          signatures: { select: { id: true }, take: 1 },
          // Modelled as a list because the FK lives on CrewInvoice, but
          // @@unique([tenantId, documentId]) means there is at most one.
          crewInvoices: { select: { id: true }, take: 1 },
        },
      });
      if (!document) {
        return NextResponse.json({ error: "Document not found" }, { status: 404 });
      }

      const access = getPublicDocumentAccess(document, "sign");
      if (!access.allowed) {
        if (access.reason === "expired") {
          await prisma.document.updateMany({
            where: { id: document.id, status: { in: ["SENT", "VIEWED"] } },
            data: { status: "EXPIRED" },
          });
          return gone("expired");
        }
        if (access.reason === "cancelled") return gone("cancelled");
        if (access.reason === "internal-template" || access.reason === "draft") {
          return NextResponse.json({ error: "Document not found" }, { status: 404 });
        }
        return NextResponse.json({ error: "This document is not open for signature" }, { status: 409 });
      }
      if (!document.template.requiresSignature) {
        return NextResponse.json({ error: "This document does not require a signature" }, { status: 409 });
      }
      if (document.signatures.length) {
        return NextResponse.json({ error: "This document has already been signed" }, { status: 409 });
      }

      // The signer's answers, merged over whatever the producer prefilled. The
      // required-field rule is the donor's (lib/document-signer-fields) and is
      // enforced HERE, not only in the browser: a document must not be able to
      // reach COMPLETED structurally empty just because a client skipped it.
      const submitted =
        body.formData && typeof body.formData === "object" && !Array.isArray(body.formData)
          ? (body.formData as Record<string, unknown>)
          : {};
      const existing =
        document.formData && typeof document.formData === "object" && !Array.isArray(document.formData)
          ? (document.formData as Record<string, unknown>)
          : {};
      const fieldSchema = (document.template.fieldSchema ?? { sections: [] }) as unknown as FieldSchema;
      // Only the fields this template gives the signer reach the document.
      // See acceptSignerFields for what the unbounded merge allowed.
      const mergedFormData = {
        ...existing,
        ...acceptSignerFields(fieldSchema, submitted),
      };
      // The producer's terms first: the signer cannot enter them, so no answer
      // the signer gives can complete this document. A deal memo signed with
      // the rate blank still booked the crew line.
      const missingProducer = producerRequiredFieldErrors(fieldSchema, mergedFormData);
      if (Object.keys(missingProducer).length > 0) {
        return NextResponse.json(
          {
            error: `This document is missing ${producerMissingFieldList(fieldSchema, missingProducer)} from the sender. Ask them to fill it in before you sign.`,
            producerFieldErrors: missingProducer,
          },
          { status: 409 },
        );
      }
      const fieldErrors = Array.isArray(fieldSchema.sections)
        ? signerRequiredFieldErrors(fieldSchema, mergedFormData)
        : {};
      if (Object.keys(fieldErrors).length > 0) {
        return NextResponse.json(
          {
            error: "Complete every required field before signing.",
            fieldErrors,
          },
          { status: 400 },
        );
      }

      const userAgent = (request.headers.get("user-agent") ?? "unknown").slice(0, 1000);
      const signerIP = (rateCheck.ip || "unknown").slice(0, 200);
      const completedAt = new Date();

      await prisma.$transaction(async (tx) => {
        const claimed = await tx.document.updateMany({
          where: {
            id: document.id,
            tenantId: resolved.tenantId,
            status: { in: ["SENT", "VIEWED"] },
          },
          data: {
            status: "COMPLETED",
            completedAt,
            formData: mergedFormData as Prisma.InputJsonValue,
            recipientName: document.recipientName ?? signerName,
          },
        });
        if (claimed.count !== 1) throw new SignatureConflict();
        // A crew invoice's payout answer belongs on the invoice, not only in
        // the document it arrived in. The list's Method column, the bill that
        // goes to QuickBooks and the producer marking the payment all read
        // CrewInvoice; before this, all three read a column nothing wrote, and
        // the crew member's answer sat in a JSON blob nobody opened.
        //
        // Only the two methods a bill can execute are accepted. Anything else
        // is a document that predates the payout question, or a client sending
        // its own value, and either way the producer's own record stays the
        // one that decides how the money moves.
        const crewInvoice = document.crewInvoices[0];
        if (crewInvoice) {
          const method = mergedFormData.paymentMethod;
          const details = crewPaymentDetailsFromAnswer(mergedFormData.paymentDetails);
          // Written field by field rather than through a spread: a conditional
          // spread into `data` type-checks even when the branch is wrong, and
          // this row is money.
          //
          // Submitting the invoice is what turns it from SENT into RETURNED.
          // Nothing else writes that status, so before this the crew list
          // showed every submitted invoice as still out with the crew member.
          const data: Prisma.CrewInvoiceUpdateInput = { status: "RETURNED" };
          if (isQuickBooksCrewPaymentMethod(method)) data.paymentMethod = method;
          if (details) data.paymentDetails = details;
          await tx.crewInvoice.update({
            where: { id: crewInvoice.id },
            data,
          });
        }
        await tx.signature.create({
          data: {
            tenantId: resolved.tenantId,
            documentId: document.id,
            signerName,
            signerIP,
            userAgent,
            agreedAt: completedAt,
          },
        });
      });

      // The returned invoice mirrors to QuickBooks as a vendor Bill, so the
      // producer pays it from the books they already keep. Best effort, after
      // the commit: the signature above is the part that must not fail, and
      // a QuickBooks outage leaves qbSyncError set for the Mirror button.
      const returnedInvoice = document.crewInvoices[0];
      if (returnedInvoice) {
        try {
          await syncCrewInvoiceToQB(returnedInvoice.id);
        } catch (syncError) {
          logError({ route: "POST /api/doc/[token]/sign", step: "syncCrewInvoiceToQB" }, syncError);
        }
      }

      // A signed crew deal memo books the roster line it was written for.
      // Best effort for the same reason as the bill above: the signature is
      // recorded, and a producer can still set the line by hand.
      try {
        await bookRosterLineForSignedDealMemo(document);
      } catch (bookingError) {
        logError({ route: "POST /api/doc/[token]/sign", step: "crewDealMemoBooking" }, bookingError);
      }

      return NextResponse.json({ success: true, completedAt: completedAt.toISOString() });
    });
  } catch (error) {
    if (error instanceof SignatureConflict || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      return NextResponse.json({ error: "This document has already been signed" }, { status: 409 });
    }
    logError({ route: "POST /api/doc/[token]/sign" }, error);
    return NextResponse.json({ error: "Could not record signature" }, { status: 500 });
  }
}
