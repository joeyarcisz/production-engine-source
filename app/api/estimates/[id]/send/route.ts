import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { logError } from "@/lib/logger";
import { refuseIfLinkedProjectClosed } from "@/lib/wrap-access";
import { generateViewToken, viewTokenDefaultExpiry } from "@/lib/estimate-portal";
import { Events } from "@/lib/analytics-events";
import { trackServerEvent } from "@/lib/server-analytics";
import { singleEstimateUrl } from "@/lib/scenario-options";
import { formatAdminDate } from "@/lib/dates";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";

// PE seam: sender identity is tenant data (TenantConfig), never a code literal.
const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  const rateCheck = await rateLimitGuard(RATE_LIMITS.emailSend);
  if (rateCheck.blocked) return rateCheck.response;

  try {
    const { id } = await params;

    const estimate = await prisma.estimate.findFirst({
      where: { id },
      include: { contact: true },
    });

    if (!estimate) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }
    // Sending mints or refreshes the client link, so a closed job refuses it
    // like a new share link. A bid outlives a job moved to Deleted, so only a
    // job closed through Wrap refuses (lib/share-route-handler.ts).
    const closedError = await refuseIfLinkedProjectClosed(
      estimate.projectId,
      "send this estimate",
      { outlivesDeletedJob: true },
    );
    if (closedError) return closedError;

    if (!estimate.contact) {
      return NextResponse.json(
        { error: "No contact linked to this estimate" },
        { status: 400 }
      );
    }

    if (!estimate.contact.email) {
      return NextResponse.json(
        { error: "Contact has no email address" },
        { status: 400 }
      );
    }

    // Ensure the estimate has a viewToken so the email can include the portal link.
    // Send is also the cue to refresh the expiry: clients should always have
    // at least a full window from the moment we email them.
    let viewToken = estimate.viewToken;
    if (!viewToken) {
      viewToken = generateViewToken();
    }
    await prisma.estimate.update({
      where: { id },
      data: { viewToken, viewTokenExpiresAt: viewTokenDefaultExpiry() },
    });
    const portalUrl = singleEstimateUrl(viewToken);

    const resendApiKey = process.env.RESEND_API_KEY;
    if (!resendApiKey) {
      return NextResponse.json(
        { error: "Email service not configured" },
        { status: 503 }
      );
    }

    // PE seam: tenant mail identity comes from TenantConfig (scoped client),
    // with the platform default as fallback. Never a code literal.
    const mailConfig = await prisma.tenantConfig.findFirst({
      select: { companyName: true, resendSenderEmail: true, bccEmail: true, replyToEmail: true },
    });
    const companyName = mailConfig?.companyName ?? "Production Engine";
    const brand = await getWorkspaceBrand();

    const contactFirstName = estimate.contact.name.split(" ")[0];
    // A quote expiry a client reads and plans around. The bare
    // toLocaleDateString had no timeZone at all, so it rendered in whatever
    // zone the serverless region happened to run in and the same estimate could
    // show two different expiry dates across deployments. formatAdminDate
    // resolves the workspace's own zone from the request's tenant scope.
    const validUntilStr = estimate.validUntil
      ? formatAdminDate(estimate.validUntil, {
          year: "numeric",
          month: "long",
          day: "numeric",
        })
      : null;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
        <div style="padding-bottom: 16px; margin-bottom: 24px;">
          ${renderEmailBrandHeader(brand)}
        </div>
        <div style="font-size: 15px; line-height: 1.7;">
          <p>Hi ${escapeHtml(contactFirstName)},</p>
          <p>Your estimate for <strong>${escapeHtml(estimate.title)}</strong> is ready to review.</p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${portalUrl}" style="display: inline-block; background: #1a1a1a; color: #ffffff; text-decoration: none; padding: 14px 32px; font-size: 12px; letter-spacing: 2px; text-transform: uppercase; font-weight: bold;">View Estimate</a>
          </div>
          <p style="font-size: 13px; color: #666;">Click the button above to view your estimate and approve or request changes. The link works on any device.</p>
          ${validUntilStr ? `<p>This estimate is valid until ${escapeHtml(validUntilStr)}.</p>` : ""}
          <p>If you have any questions, feel free to reply to this email.</p>
        </div>
        <div style="border-top: 1px solid #ddd; margin-top: 32px; padding-top: 16px; font-size: 12px; color: #999;">
          <p style="margin: 0;">${escapeHtml(companyName)}</p>
        </div>
      </div>
    `;

    const { isEmailAccepted, sendEmail } = await import("@/lib/resend-client");

    const sent = await sendEmail(
      {
        from: mailConfig?.resendSenderEmail ?? PLATFORM_MAIL_FROM,
        to: estimate.contact.email,
        // PE seam: the tenant's own oversight copy (TenantConfig.bccEmail)
        // replaces the donor's hardcoded cc.
        ...(mailConfig?.bccEmail ? { bcc: mailConfig.bccEmail } : {}),
        // The body invites a reply, so it has to reach the workspace, not the
        // no-reply sender.
        ...(mailConfig?.replyToEmail ? { replyTo: mailConfig.replyToEmail } : {}),
        subject: `Estimate ${estimate.estimateNumber ?? ""} - ${estimate.title.replace(/[\r\n]/g, " ").slice(0, 200)}`,
        html,
      },
      { route: "POST /api/estimates/[id]/send" },
    );

    // CRITICAL: only mark SENT, bump lastContact, and write activity if
    // Resend actually accepted the message. The previous direct-send
    // ignored Resend's `{ error: {...} }` return shape, so a bounced
    // address would still flip status → SENT and bump lastContact,
    // making the system lie to the producer about delivery.
    if (!isEmailAccepted(sent)) {
      return NextResponse.json(
        {
          error: "Email send failed",
          detail: sent.error ?? "Email provider did not accept the message",
        },
        { status: 502 },
      );
    }

    // Every send writes the estimate (the link above, and SENT on a draft),
    // which bumps updatedAt. The builder's next save carries the version it
    // loaded, so the new one goes back in the response or that save reads as
    // somebody else's edit.
    const written =
      estimate.status === "DRAFT"
        ? await prisma.estimate.update({
            where: { id },
            data: { status: "SENT" },
            select: { updatedAt: true },
          })
        : await prisma.estimate.findFirst({ where: { id }, select: { updatedAt: true } });

    if (estimate.contactId) {
      await prisma.contact.update({
        where: { id: estimate.contactId },
        data: { lastContact: new Date() },
      });
    }

    await logActivity({
      type: "email_sent",
      description: `Estimate ${estimate.estimateNumber ?? ""} sent to ${estimate.contact.email}`,
      contactId: estimate.contactId ?? undefined,
      opportunityId: estimate.opportunityId ?? undefined,
    });

    // PostHog: estimate funnel "sent" step. Pairs with PUBLIC_ESTIMATE_VIEWED
    // (client opens the portal) and ESTIMATE_ACCEPTED (client says yes).
    trackServerEvent(
      Events.ESTIMATE_SENT,
      { distinctId: user.id, tenantId: user.tenantId },
      {
        estimateId: estimate.id,
        estimateTotalCents: estimate.totalCents,
        userRole: user.role,
      },
    );

    return NextResponse.json({
      success: true,
      sentTo: estimate.contact.email,
      updatedAt: written?.updatedAt.toISOString() ?? null,
    });
  } catch (error) {
    logError({ route: "POST /api/estimates/[id]/send" }, error);
    return NextResponse.json({ error: "Failed to send email" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
