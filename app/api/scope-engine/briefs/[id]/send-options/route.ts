import { NextResponse } from "next/server";

import { requireAdminUser } from "@/lib/admin-auth";
import { Events } from "@/lib/analytics-events";
import { logActivity } from "@/lib/activity";
import {
  ClientOptionsError,
  prepareClientOptionsLink,
} from "@/lib/client-options";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { withTenantRoute } from "@/lib/route-tenant";
import { trackServerEvent } from "@/lib/server-analytics";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const rateCheck = await rateLimitGuard(RATE_LIMITS.emailSend);
  if (rateCheck.blocked) return rateCheck.response;

  try {
    const { id } = await params;
    const closedRefusal = await refuseIfBriefProjectClosed(id, "send options to the client");
    if (closedRefusal) return closedRefusal;

    const body = await request.json().catch(() => ({}));
    const shouldEmail = body?.email !== false;
    const prepared = await prepareClientOptionsLink(id, {
      requireEmailRecipient: shouldEmail,
    });

    let sentTo: string | null = null;
    let deliveryState: "link_ready" | "sent" = "link_ready";

    if (shouldEmail) {
      const recipient = prepared.recipient!;
      const mailConfig = await prisma.tenantConfig.findFirst({
        select: { companyName: true, resendSenderEmail: true, bccEmail: true },
      });
      const companyName = mailConfig?.companyName ?? "Production Engine";
      const brand = await getWorkspaceBrand();
      const contactFirstName = recipient.name.split(" ")[0];
      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <div style="padding-bottom: 16px; margin-bottom: 24px;">
            ${renderEmailBrandHeader(brand)}
          </div>
          <div style="font-size: 15px; line-height: 1.7;">
            <p>Hi ${escapeHtml(contactFirstName)},</p>
            <p>Your production options for <strong>${escapeHtml(prepared.briefTitle)}</strong> are ready to review. We have put together a few ways to approach this, so you can pick the one that fits.</p>
            <div style="text-align: center; margin: 32px 0;">
              <a href="${prepared.optionsUrl}" style="display: inline-block; background: #1a1a1a; color: #ffffff; text-decoration: none; padding: 14px 32px; font-size: 12px; letter-spacing: 2px; text-transform: uppercase; font-weight: bold;">Review Options</a>
            </div>
            <p style="font-size: 13px; color: #666;">Open the link to compare each option side by side and approve the one you want, or request changes. The link works on any device.</p>
            <p>If you have any questions, feel free to reply to this email.</p>
          </div>
          <div style="border-top: 1px solid #ddd; margin-top: 32px; padding-top: 16px; font-size: 12px; color: #999;">
            <p style="margin: 0;">${escapeHtml(companyName)}</p>
          </div>
        </div>
      `;

      const {
        emailDeliveryFailureStatus,
        isEmailAccepted,
        sendEmail,
      } = await import("@/lib/resend-client");
      const sent = await sendEmail(
        {
          from: mailConfig?.resendSenderEmail ?? PLATFORM_MAIL_FROM,
          to: recipient.email,
          ...(mailConfig?.bccEmail ? { bcc: mailConfig.bccEmail } : {}),
          subject: `Production options - ${prepared.briefTitle.replace(/[\r\n]/g, " ").slice(0, 180)}`,
          html,
        },
        { route: "POST /api/scope-engine/briefs/[id]/send-options" },
      );

      if (!isEmailAccepted(sent)) {
        const failureStatus = emailDeliveryFailureStatus(sent);
        return NextResponse.json(
          {
            error: failureStatus === 503
              ? "Email delivery is not configured."
              : "Email delivery was not accepted by the provider.",
            detail: sent.error,
            optionsUrl: prepared.optionsUrl,
            sentTo: null,
            count: prepared.count,
            deliveryState: sent.deliveryState,
          },
          { status: failureStatus },
        );
      }

      sentTo = recipient.email;
      deliveryState = "sent";
      trackServerEvent(
        Events.ESTIMATE_SENT,
        { distinctId: auth.id, tenantId: auth.tenantId },
        {
          estimateCount: prepared.count,
          userRole: auth.role,
          channel: "options",
          providerMessageId: sent.id,
        },
      );
      try {
        await prisma.contact.update({
          where: { id: recipient.id },
          data: { lastContact: new Date() },
        });
      } catch (contactError) {
        logError(
          { route: "POST /api/scope-engine/briefs/[id]/send-options receipt" },
          contactError,
        );
      }
    }

    try {
      await logActivity({
        type: shouldEmail ? "email_sent" : "note",
        description: shouldEmail
          ? `Sent ${prepared.count} production options for "${prepared.briefTitle}" to ${sentTo}`
          : `Generated a client options link (${prepared.count} scenarios) for "${prepared.briefTitle}"`,
        contactId: prepared.recipient?.id,
        metadata: {
          action: shouldEmail ? "client_options_sent" : "client_options_link_generated",
          deliveryState,
          count: prepared.count,
        },
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/scope-engine/briefs/[id]/send-options receipt" },
        activityError,
      );
    }

    return NextResponse.json({
      success: true,
      optionsUrl: prepared.optionsUrl,
      sentTo,
      count: prepared.count,
      deliveryState,
    });
  } catch (error) {
    if (error instanceof ClientOptionsError) {
      const status = error.code === "NOT_FOUND" ? 404 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    logError({ route: "POST /api/scope-engine/briefs/[id]/send-options" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
