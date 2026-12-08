import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  emailDeliveryFailureStatus,
  isEmailAccepted,
  sendEmail,
} from "@/lib/resend-client";
import { generatePublicToken } from "@/lib/tokens";
import { buildInboundReplyAddress } from "@/lib/opportunity-inbound";

async function POSTInner(
  _: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id, messageId } = await params;
  const message = await prisma.opportunityMessage.findFirst({
    where: { id: messageId, opportunityId: id },
  });
  if (!message) {
    return NextResponse.json({ error: "Message not found" }, { status: 404 });
  }
  if (message.status !== "draft") {
    return NextResponse.json({ error: "Message already sent" }, { status: 409 });
  }
  const config = await prisma.tenantConfig.findFirst({
    select: { resendSenderEmail: true, replyToEmail: true, bccEmail: true },
  });
  const from = config?.resendSenderEmail || process.env.PE_MAIL_FROM;
  if (!from) {
    return NextResponse.json(
      { error: "Configure the workspace email sender before sending" },
      { status: 409 },
    );
  }
  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json(
      { error: "Email service not configured" },
      { status: 503 },
    );
  }
  // The reply-to that brings an answer back onto the opportunity. The token is
  // minted per message and stored on the row, so the webhook resolves both the
  // opportunity and the tenant from it (see lib/opportunity-inbound.ts).
  // Without PE_INBOUND_EMAIL_DOMAIN there is no address to build, and the mail
  // keeps whatever reply-to the workspace configured.
  const inboundToken = message.inboundReplyToken ?? generatePublicToken();
  const inboundReplyTo = buildInboundReplyAddress(inboundToken);

  const sent = await sendEmail(
    {
      from,
      to: message.toAddresses,
      subject: message.subject,
      text: message.bodyText,
      replyTo: inboundReplyTo || config?.replyToEmail || undefined,
      bcc: config?.bccEmail || undefined,
    },
    { route: "POST /api/people/opportunities/[id]/messages/[messageId]/send" },
  );
  if (!isEmailAccepted(sent)) {
    return NextResponse.json(
      { error: sent.error || "Email provider did not accept the message" },
      { status: emailDeliveryFailureStatus(sent) },
    );
  }
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.opportunityMessage.update({
      where: { id: messageId },
      data: {
        status: "sent",
        sentAt: new Date(),
        resendMessageId: sent.id,
        // Only stored when it was actually put on the mail. A token on a row
        // whose message never carried it would match a reply that cannot exist.
        ...(inboundReplyTo ? { inboundReplyToken: inboundToken } : {}),
      },
    });
    await tx.opportunity.update({
      where: { id },
      data: { lastTouch: new Date(), nextAction: null },
    });
    return row;
  });
  return NextResponse.json(updated);
}

export const POST = withTenantRoute(POSTInner);
