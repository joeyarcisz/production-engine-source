import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { buildShareUrl } from "@/lib/share-tokens";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import {
  documentShareDelivery,
  documentShareEmail,
} from "@/lib/document-share";
import { sendEmail } from "@/lib/resend-client";
import {
  companyDocumentShareExpiry,
  generateCompanyDocumentShareToken,
} from "@/lib/company-documents";
import { zodMessage } from "@/lib/zod-message";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "no-reply@production-engine.com";

const shareSchema = z
  .object({
    label: z.string().trim().max(200).optional(),
    recipientName: z.string().trim().max(200).optional(),
    recipientEmail: z
      .union([z.string().trim().email().max(320), z.literal("")])
      .optional(),
    expiry: z.enum(["7d", "30d", "90d", "never"]).default("never"),
    sendEmail: z.boolean().default(false),
  })
  .strict();

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const document = await prisma.companyDocument.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, title: true },
  });
  if (!document)
    return NextResponse.json({ error: "Document not found" }, { status: 404 });

  const parsed = shareSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error, "Invalid share") },
      { status: 400 },
    );
  // Ticking "send" without an address is the one case the form cannot recover
  // from on its own: the share would be created and quietly never delivered.
  if (parsed.data.sendEmail && !parsed.data.recipientEmail) {
    return NextResponse.json(
      { error: "Add a recipient email to send this document." },
      { status: 400 },
    );
  }
  // Asking for the email is what makes this a send. A share created without it
  // is a link the producer will copy, and inventing a delivery attempt for that
  // would be its own lie.
  const wants = parsed.data.sendEmail && Boolean(parsed.data.recipientEmail);
  if (wants) {
    // Mail on the wire for a signed-in user, to an address that user supplies.
    // The same ceiling every other send in the product sits behind. It runs
    // before the row is written so a refused send leaves no orphan share.
    const limited = await rateLimitGuard(RATE_LIMITS.emailSend);
    if (limited.blocked) return limited.response;
  }
  const token = generateCompanyDocumentShareToken();
  const expiresAt = companyDocumentShareExpiry(parsed.data.expiry);
  const share = await prisma.companyDocumentShare.create({
    data: {
      tenantId: auth.tenantId,
      companyDocumentId: document.id,
      token,
      label: parsed.data.label || null,
      recipientName: parsed.data.recipientName || null,
      recipientEmail: parsed.data.recipientEmail?.toLowerCase() || null,
      expiresAt,
    },
    select: {
      id: true,
      token: true,
      label: true,
      recipientName: true,
      recipientEmail: true,
      expiresAt: true,
      createdAt: true,
    },
  });
  const url = buildShareUrl("library", share.token, request);

  const sendResult = wants
    ? await sendLibraryShare({
        to: share.recipientEmail as string,
        recipientName: share.recipientName,
        title: document.title,
        url,
      })
    : null;
  const delivery = sendResult
    ? documentShareDelivery(sendResult)
    : {
        requested: parsed.data.sendEmail,
        sent: false,
        mode: "dry-run" as const,
        message: null,
      };
  const sentAt = sendResult?.id ? new Date() : null;
  if (sendResult) {
    await prisma.companyDocumentShare.update({
      where: { id: share.id },
      data: {
        lastEmailSentAt: sentAt,
        lastEmailProviderId: sendResult.id,
        lastEmailError: sendResult.error,
      },
    });
  }

  return NextResponse.json(
    {
      share: {
        ...share,
        url,
        expiresAt: share.expiresAt?.toISOString() ?? null,
        createdAt: share.createdAt.toISOString(),
        lastEmailSentAt: sentAt?.toISOString() ?? null,
      },
      delivery,
      emailSent: delivery.sent,
      emailError: delivery.sent ? null : delivery.message,
    },
    { status: 201 },
  );
}

/**
 * PE seam: mail identity is tenant data (TenantConfig.resendSenderEmail /
 * bccEmail) with the platform address as the fallback, never a code literal.
 */
async function sendLibraryShare(input: {
  to: string;
  recipientName: string | null;
  title: string;
  url: string;
}) {
  const mailConfig = await prisma.tenantConfig.findFirst({
    select: { companyName: true, resendSenderEmail: true, bccEmail: true },
  });
  const companyName = mailConfig?.companyName ?? "Production Engine";
  const mail = documentShareEmail({
    companyName,
    documentTitle: input.title,
    recipientName: input.recipientName,
    url: input.url,
  });
  return sendEmail(
    {
      from: mailConfig?.resendSenderEmail ?? PLATFORM_MAIL_FROM,
      to: input.to,
      ...(mailConfig?.bccEmail ? { bcc: mailConfig.bccEmail } : {}),
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    },
    { route: "POST /api/library/documents/[id]/share" },
  );
}

export const POST = withTenantRoute(POSTInner);
