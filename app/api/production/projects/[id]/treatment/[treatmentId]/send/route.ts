import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Send a treatment to the client.
 *
 * Mints (or rotates) a 64-char hex viewToken with a 90-day expiry, flips
 * status DRAFT -> SUBMITTED, supersedes any other non-superseded
 * treatments for the project, AND now actually emails the client the
 * share link. Until 2026-05-29 this route minted the token + flipped
 * status but never sent an email; the producer had to manually compose
 * the share link into a separate email, defeating the point of a "Send"
 * button. Post-demo audit flagged it as BROKEN; this commit closes it.
 *
 * Idempotent on resend: if status is already SUBMITTED and the token is
 * still valid, returns the existing token (and re-sends the email); if
 * expired or null, mints a fresh one.
 */
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import {
  generateTreatmentViewToken,
  treatmentViewTokenDefaultExpiry,
} from "@/lib/treatment-portal";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

// PE seam: from-addresses are tenant data (TenantConfig.resendSenderEmail)
// with a PLATFORM fallback; never a hardcoded mailbox.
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
  { params }: { params: Promise<{ id: string; treatmentId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id, treatmentId } = await params;

    const closedRefusal = await refuseIfProjectClosed(id, "send the treatment");
    if (closedRefusal) return closedRefusal;

    const existing = await prisma.treatment.findFirst({
      where: { id: treatmentId, projectId: id },
      select: {
        id: true,
        status: true,
        version: true,
        viewToken: true,
        viewTokenExpiresAt: true,
        project: {
          select: {
            id: true,
            // PE seam: donor Project.title is Project.name (module 3).
            name: true,
            contact: {
              select: { id: true, name: true, email: true },
            },
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (existing.status === "SUPERSEDED") {
      return NextResponse.json(
        { error: "This version is historical. Make a new draft before emailing it to the client." },
        { status: 409 },
      );
    }
    if (!existing.project.contact) {
      return NextResponse.json(
        { error: "No contact linked to this project; can't send treatment" },
        { status: 400 },
      );
    }
    if (!existing.project.contact.email) {
      return NextResponse.json(
        { error: "Project contact has no email address; can't send treatment" },
        { status: 400 },
      );
    }

    const now = new Date();
    const tokenIsLive =
      existing.viewToken &&
      (!existing.viewTokenExpiresAt ||
        existing.viewTokenExpiresAt.getTime() > now.getTime());

    const viewToken = tokenIsLive
      ? existing.viewToken
      : generateTreatmentViewToken();
    const viewTokenExpiresAt = tokenIsLive
      ? existing.viewTokenExpiresAt
      : treatmentViewTokenDefaultExpiry();

    // The token makes the link ready to send, but it is not a delivery
    // receipt. Keep status/sibling state untouched until the provider returns
    // an acceptance id.
    const tokenized = await prisma.treatment.update({
      where: { id: treatmentId },
      data: { viewToken, viewTokenExpiresAt },
      select: {
        id: true,
        status: true,
        version: true,
        viewToken: true,
        viewTokenExpiresAt: true,
      },
    });

    // Actually send the email. Before this commit, the "Send" button
    // minted the token + flipped status but never emailed the client; the
    // producer had to manually compose the share link into a separate
    // email. Now the route delivers, then logs the activity.
    // PE seam: link origin comes from the request (donor hardcoded the GLM
    // domain) and email branding is tenant data (donor stamped GLM).
    const { buildShareUrl } = await import("@/lib/share-tokens");
    const portalUrl = buildShareUrl("treatment", tokenized.viewToken ?? "", _request);
    const mailConfig = await prisma.tenantConfig.findFirst({
      select: { companyName: true, resendSenderEmail: true, bccEmail: true },
    });
    const companyName = mailConfig?.companyName ?? "Production Engine";
    const brand = await getWorkspaceBrand();
    const projectTitle = existing.project.name;
    const contactEmail = existing.project.contact.email;
    const contactFirstName = existing.project.contact.name.split(" ")[0];

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
        <div style="padding-bottom: 16px; margin-bottom: 24px;">
          ${renderEmailBrandHeader(brand)}
        </div>
        <div style="font-size: 15px; line-height: 1.7;">
          <p>Hi ${escapeHtml(contactFirstName)},</p>
          <p>The treatment for <strong>${escapeHtml(projectTitle)}</strong> is ready to review.</p>
          <div style="text-align: center; margin: 32px 0;">
            <a href="${portalUrl}" style="display: inline-block; background: #1a1a1a; color: #ffffff; text-decoration: none; padding: 14px 32px; font-size: 12px; letter-spacing: 2px; text-transform: uppercase; font-weight: bold;">View Treatment</a>
          </div>
          <p style="font-size: 13px; color: #666;">Click the button above to view the treatment on any device. The link stays open.</p>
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
        to: contactEmail,
        subject: `${projectTitle} treatment`,
        html,
        ...(mailConfig?.bccEmail ? { bcc: mailConfig.bccEmail } : {}),
      },
      {
        route: `POST /api/production/projects/[id]/treatment/[treatmentId]/send:${contactEmail}`,
      },
    );

    if (!isEmailAccepted(sent)) {
      // The token remains available for a manual fallback, but the treatment
      // is not newly marked submitted and no siblings are superseded.
      return NextResponse.json(
        {
          error: "Email send failed",
          detail: sent.error ?? "Email provider did not accept the message",
          // Pass the share URL back so the producer can copy-paste it
          // manually as a fallback while the underlying send issue is
          // diagnosed.
          shareUrl: `/treatment/${tokenized.viewToken}`,
        },
        { status: emailDeliveryFailureStatus(sent) },
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.treatment.updateMany({
        where: {
          projectId: id,
          id: { not: treatmentId },
          status: { notIn: ["SUPERSEDED"] },
        },
        data: {
          status: "SUPERSEDED",
          viewToken: null,
          viewTokenExpiresAt: null,
        },
      });

      return tx.treatment.update({
        where: { id: treatmentId },
        data: { status: "SUBMITTED" },
        select: {
          id: true,
          status: true,
          version: true,
          viewToken: true,
          viewTokenExpiresAt: true,
        },
      });
    });

    try {
      await logActivity({
        type: "updated",
        description: `Sent treatment v${existing.version} to ${contactEmail}`,
        projectId: id,
        metadata: { treatmentId, action: "send", recipient: contactEmail },
      });
    } catch (logErr) {
      logError(
        {
          route:
            "POST /api/production/projects/[id]/treatment/[treatmentId]/send logActivity",
        },
        logErr,
      );
    }

    return NextResponse.json({
      treatment: updated,
      shareUrl: `/treatment/${updated.viewToken}`,
      sentTo: contactEmail,
    });
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/treatment/[treatmentId]/send" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
