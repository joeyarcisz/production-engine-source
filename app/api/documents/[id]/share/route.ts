import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { resolveDocumentRecipientEmail } from "@/lib/document-recipient";
import {
  producerMissingFieldList,
  producerRequiredFieldErrors,
} from "@/lib/document-signer-fields";
import type { FieldSchema } from "@/lib/document-types";
import {
  documentShareDelivery,
  documentShareEmail,
  planDocumentShare,
} from "@/lib/document-share";
import { sendEmail } from "@/lib/resend-client";

const ROUTE = "POST /api/documents/[id]/share";
const PLATFORM_MAIL_FROM = process.env.PE_MAIL_FROM ?? "no-reply@production-engine.com";

type Context = { params: Promise<{ id: string }> };

async function POSTInner(request: Request, { params }: Context) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const document = await prisma.document.findFirst({
    where: { id },
    include: {
      template: {
        select: { isExternal: true, name: true, requiresSignature: true, fieldSchema: true },
      },
    },
  });
  if (!document) return NextResponse.json({ error: "Document not found" }, { status: 404 });

  const fieldSchema = (document.template.fieldSchema ?? { sections: [] }) as unknown as FieldSchema;
  const formData =
    document.formData && typeof document.formData === "object" && !Array.isArray(document.formData)
      ? (document.formData as Record<string, unknown>)
      : {};
  const missingProducer = producerRequiredFieldErrors(fieldSchema, formData);
  const plan = planDocumentShare({
    status: document.status,
    isExternal: document.template.isExternal,
    // The column when it is set, otherwise the address the template already
    // holds in formData. Without the fallback, a crew invoice created through
    // a path that fills crewMemberEmail and not the column cannot be shared,
    // and the 400 tells the producer to add an email the document is already
    // showing them.
    recipientEmail: resolveDocumentRecipientEmail(document),
    missingProducerFields: producerMissingFieldList(fieldSchema, missingProducer),
  });
  if (!plan.ok) {
    return NextResponse.json(
      {
        error: plan.error,
        ...(Object.keys(missingProducer).length ? { fieldErrors: missingProducer } : {}),
      },
      { status: plan.httpStatus },
    );
  }

  // This route now puts mail on the wire on behalf of a signed-in user, to an
  // address that user supplies. The same ceiling every other send in the
  // product sits behind.
  const limited = await rateLimitGuard(RATE_LIMITS.emailSend);
  if (limited.blocked) return limited.response;

  // The DRAFT -> SENT transition is deliberately NOT gated on the email. It is
  // ported from the donor (gearedlikeamachine
  // app/api/documents/[id]/share/route.ts:137-148), and without it the
  // recipient's link is dead: getPublicDocumentAccess rejects DRAFT. A
  // producer who shares by copying the link needs it live whether or not mail
  // went out, so the status change stands on its own and `delivery` below
  // reports the send separately.
  const sharedAt = new Date();
  await prisma.document.updateMany({
    where: plan.transitionedToSent
      ? { id: document.id, status: "DRAFT" }
      : { id: document.id },
    data: {
      ...(plan.transitionedToSent ? { status: "SENT" as const } : {}),
      lastEmailRecipient: plan.recipientEmail,
    },
  });

  const url = `${new URL(request.url).origin}/d/${document.token}`;

  // PE seam: mail identity is tenant data (TenantConfig), with the platform
  // address as the fallback. Never a code literal, and no platform-wide bcc:
  // a workspace opts into its own oversight copy.
  const mailConfig = await prisma.tenantConfig.findFirst({
    select: { companyName: true, resendSenderEmail: true, bccEmail: true },
  });
  const companyName = mailConfig?.companyName ?? "Production Engine";
  const mail = documentShareEmail({
    companyName,
    documentTitle: document.template.name,
    recipientName: document.recipientName,
    url,
    requiresSignature: document.template.requiresSignature,
  });
  const sent = await sendEmail(
    {
      from: mailConfig?.resendSenderEmail ?? PLATFORM_MAIL_FROM,
      to: plan.recipientEmail,
      ...(mailConfig?.bccEmail ? { bcc: mailConfig.bccEmail } : {}),
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    },
    { route: ROUTE },
  );

  // Columns that already existed for exactly this, including the index on
  // lastEmailProviderId that no row had ever carried a value for. The provider
  // id is what a delivery webhook correlates on; PE has one for call sheets and
  // not yet for documents, so this stores the handle that makes it possible.
  await prisma.document.updateMany({
    where: { id: document.id },
    data: {
      lastEmailSentAt: sent.id ? sharedAt : null,
      lastEmailProviderId: sent.id,
      lastEmailError: sent.error,
    },
  });

  return NextResponse.json({
    url,
    to: plan.recipientEmail,
    status: plan.nextStatus,
    transitionedToSent: plan.transitionedToSent,
    // Read by documentShareResultMessage so the confirmation the producer
    // sees names the link they actually sent. Every caller of that helper
    // reads this response, so they all pick it up without a change.
    requiresSignature: document.template.requiresSignature,
    sharedAt: sharedAt.toISOString(),
    delivery: documentShareDelivery(sent),
  });
}

export const POST = withTenantRoute(POSTInner);
