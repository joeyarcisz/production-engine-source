import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { isEmailAccepted, sendEmail } from "@/lib/resend-client";
import { withTenantRoute } from "@/lib/route-tenant";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ??
  "Production Engine <no-reply@production-engine.com>";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;");

async function POSTInner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest({ adminOnly: true });
  if (denied) return denied;

  const { id } = await params;
  const body = (await request.json()) as {
    subject?: unknown;
    message?: unknown;
  };
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!subject || !message) {
    return NextResponse.json(
      { error: "Subject and message are required" },
      { status: 400 },
    );
  }

  const [contact, config] = await Promise.all([
    prisma.contact.findFirst({ where: { id } }),
    prisma.tenantConfig.findFirst({
      select: {
        companyName: true,
        resendSenderEmail: true,
        replyToEmail: true,
        bccEmail: true,
      },
    }),
  ]);
  if (!contact) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }
  if (!contact.email) {
    return NextResponse.json(
      { error: "Contact has no email address" },
      { status: 400 },
    );
  }
  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json(
      { error: "Email service not configured" },
      { status: 503 },
    );
  }

  const companyName = config?.companyName ?? "Production Engine";
  const brand = await getWorkspaceBrand();
  const sent = await sendEmail(
    {
      from: config?.resendSenderEmail ?? PLATFORM_MAIL_FROM,
      to: contact.email,
      subject,
      replyTo: config?.replyToEmail ?? undefined,
      bcc: config?.bccEmail ?? undefined,
      html: `<div style="font-family:sans-serif;max-width:600px;color:#333">${renderEmailBrandHeader(brand)}<div style="white-space:pre-wrap;font-size:15px;line-height:1.6">${escapeHtml(message)}</div><div style="border-top:1px solid #ddd;margin-top:32px;padding-top:16px;font-size:12px;color:#999">${escapeHtml(companyName)}</div></div>`,
    },
    { route: `POST /api/people/contacts/[id]/email:${id}` },
  );
  if (!isEmailAccepted(sent)) {
    return NextResponse.json(
      {
        error: "Email send failed",
        detail: sent.error ?? "Email provider did not accept the message",
      },
      { status: 502 },
    );
  }

  await prisma.contact.update({
    where: { id },
    data: { lastContact: new Date() },
  });
  await logActivity({
    type: "email_sent",
    description: `Email sent: ${subject}`,
    contactId: id,
    metadata: { subject },
  });

  return NextResponse.json({ success: true });
}

export const POST = withTenantRoute(POSTInner);
