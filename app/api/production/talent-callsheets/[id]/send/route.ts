/**
 * Email a talent call sheet's share URL to each performer. Per-recipient
 * distribution mirroring the crew send route: every talent gets THEIR OWN token
 * link to /tcs/[token], which leads with their call time and a one-tap Confirm.
 * Talent are paid performers, so their confirmation is the most valuable signal.
 *
 * Recipient derivation + the idempotent ledger sync live in
 * lib/talent-call-sheet-recipients so this route and the producer status view
 * never disagree on who is on the sheet.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logActivity } from "@/lib/activity";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { formatTime } from "@/lib/printable-helpers";
import {
  buildShareUrl,
  expiryFromOption,
  generateShareToken,
} from "@/lib/share-tokens";
import {
  TALENT_RECIPIENT_SOURCE_INCLUDE,
  syncTalentCallSheetRecipients,
} from "@/lib/talent-call-sheet-recipients";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";

// PE seam: from-addresses are tenant data (TenantConfig.resendSenderEmail)
// with a PLATFORM fallback; never a hardcoded mailbox.
const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

// The workspace's wall-clock day, not the server's and not UTC. Shoot dates
// are stored at noon UTC, so a UTC render is already tomorrow for a workspace
// far enough east and crew would read the wrong day in their inbox.
function formatDateForEmail(date: Date, timeZone: string): string {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function POST_inner(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const rateCheck = await rateLimitGuard(RATE_LIMITS.bulkEmail);
  if (rateCheck.blocked) return rateCheck.response;

  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));

    if (!body.confirm) {
      return NextResponse.json(
        { error: "Pass { confirm: true } to send" },
        { status: 400 },
      );
    }

    const callSheet = await prisma.talentCallSheet.findFirst({
      where: { id },
      include: TALENT_RECIPIENT_SOURCE_INCLUDE,
    });
    if (!callSheet) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // Before the recipient ledger syncs or a link is minted: a closed job's
    // talent call sheet goes out to no one.
    const closedError = await refuseIfProjectClosed(
      callSheet.project.id,
      "send this talent call sheet",
    );
    if (closedError) return closedError;

    // PE seam: donor Project.title is Project.name here (module 3).
    const projectTitle = callSheet.project.name;

    // Sync the per-recipient ledger (idempotent by talentCallSheetId +
    // emailLower) and get back the rows, each with its own token and
    // delivery-tracking columns.
    const recipientRows = await syncTalentCallSheetRecipients(callSheet);

    // Optional single-recipient resend: { recipientId } sends to just that one
    // person (the per-row "Resend" in the producer status view). Absent => all.
    const onlyRecipientId =
      typeof body.recipientId === "string" ? body.recipientId : null;
    const targetRows = onlyRecipientId
      ? recipientRows.filter((r) => r.id === onlyRecipientId)
      : recipientRows;
    if (onlyRecipientId && targetRows.length === 0) {
      return NextResponse.json({ error: "Recipient not found" }, { status: 404 });
    }

    // Skipped = talent on the sheet with no emailable address. Deduped-away
    // duplicates are not "skipped", so derive this from the source rows (those
    // missing a cast-member email) rather than (calls - recipients).
    const skipped = onlyRecipientId
      ? 0
      : callSheet.talentCalls.filter((tc) => !tc.castMember?.email).length;

    if (recipientRows.length === 0) {
      return NextResponse.json({ sent: 0, skipped, emails: [] });
    }

    const resendApiKey = process.env.RESEND_API_KEY;
    if (!resendApiKey) {
      return NextResponse.json(
        { error: "Email service not configured" },
        { status: 503 },
      );
    }

    // PE seam: sender identity + letterhead branding come from TenantConfig.
    const mailConfig = await prisma.tenantConfig.findFirst({
      select: { companyName: true, resendSenderEmail: true, bccEmail: true },
    });
    const companyName = mailConfig?.companyName ?? "Production Engine";
    const brand = await getWorkspaceBrand();

    // Ensure the call sheet has a share token and ALWAYS refresh its 90-day
    // expiry on send. A freshly re-sent sheet must never carry an old expiry.
    const shareToken = callSheet.shareToken ?? generateShareToken();
    await prisma.talentCallSheet.update({
      where: { id },
      data: { shareToken, shareExpiresAt: expiryFromOption("90d") },
    });

    const dateStr = formatDateForEmail(callSheet.shootDate, await getTenantTimeZone());
    const generalCallStr = formatTime(callSheet.generalCallTime) ?? "";
    const locationStr = callSheet.locationName || "TBD";

    const { isEmailAccepted, sendEmail } = await import("@/lib/resend-client");

    const emailsSent: string[] = [];
    const failed: string[] = [];

    for (const recipient of targetRows) {
      // Each recipient gets THEIR OWN link, not the shared sheet token, so the
      // landing page can lead with their call time + a one-tap Confirm.
      const viewUrl = buildShareUrl("tcs", recipient.token, request);
      const personalCallStr =
        formatTime(recipient.personalCall ?? callSheet.generalCallTime) ?? "";
      const isPersonal = personalCallStr !== generalCallStr;
      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <div style="padding-bottom: 16px; margin-bottom: 24px;">
            ${renderEmailBrandHeader(brand)}
          </div>
          <div style="font-size: 15px; line-height: 1.7;">
            <p>Hi ${escapeHtml(recipient.name.split(" ")[0])},</p>
            <p>Your talent call sheet for <strong>${escapeHtml(projectTitle)}</strong>:</p>
            <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Date</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(dateStr)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">${isPersonal ? "Your Call" : "Call Time"}</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(personalCallStr)}${isPersonal ? ` <span style="color:#999; font-weight:400; font-size:12px;">(General call ${escapeHtml(generalCallStr)})</span>` : ""}</td>
              </tr>
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Location</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(locationStr)}</td>
              </tr>
            </table>
            <div style="text-align: center; margin: 28px 0;">
              <a href="${viewUrl}" style="display: inline-block; background: #1a1a1a; color: #ffffff; text-decoration: none; padding: 14px 32px; font-size: 12px; letter-spacing: 2px; text-transform: uppercase; font-weight: bold;">View Call Sheet</a>
            </div>
            <p style="font-size: 13px; color: #666;">Tap the button above for your full schedule, location details, and content capture information on your phone.</p>
          </div>
          <div style="border-top: 1px solid #ddd; margin-top: 32px; padding-top: 16px; font-size: 12px; color: #999;">
            <p style="margin: 0;">${escapeHtml(companyName)}</p>
          </div>
        </div>
      `;

      // sendEmail handles both throws and Resend's `{error}` return shape; a
      // bounced or suppression-list rejection flips the row to `failed` rather
      // than being silently counted as delivered.
      const result = await sendEmail(
        {
          from: mailConfig?.resendSenderEmail ?? PLATFORM_MAIL_FROM,
          to: recipient.email,
          ...(mailConfig?.bccEmail ? { bcc: mailConfig.bccEmail } : {}),
          subject: `${projectTitle} Talent Call Sheet: ${dateStr}`,
          html,
        },
        {
          route: `POST /api/production/talent-callsheets/[id]/send:${recipient.email}`,
        },
      );
      // Record per-recipient delivery status on the ledger row. Webhook events
      // later upgrade `sent` to `delivered`.
      try {
        await prisma.talentCallSheetRecipient.update({
          where: { id: recipient.id },
          data: !isEmailAccepted(result)
            ? {
                emailStatus: "failed",
                emailError: result.error,
                emailAttempts: { increment: 1 },
              }
            : {
                emailStatus: "sent",
                emailProviderId: result.id,
                emailSentAt: new Date(),
                emailError: null,
                emailAttempts: { increment: 1 },
              },
        });
      } catch (statusError) {
        logError(
          { route: "POST /api/production/talent-callsheets/[id]/send (status)" },
          statusError,
        );
      }

      if (!isEmailAccepted(result)) {
        failed.push(recipient.email);
      } else {
        emailsSent.push(recipient.email);
      }
    }

    if (emailsSent.length === 0 && failed.length > 0) {
      return NextResponse.json(
        {
          error: "Email provider did not accept any messages",
          sent: 0,
          failed: failed.length,
          skipped,
          emails: [],
        },
        { status: 502 },
      );
    }

    if (emailsSent.length > 0) {
      // Mark the sheet sent (preserves the prior status-on-send behavior).
      try {
        await prisma.talentCallSheet.update({
          where: { id },
          data: { status: "sent" },
        });
      } catch (statusError) {
        logError(
          { route: "POST /api/production/talent-callsheets/[id]/send (sheet-status)" },
          statusError,
        );
      }
      try {
        await logActivity({
          type: "email_sent",
          description: `Sent talent call sheet for ${dateStr}`,
          projectId: callSheet.project.id,
          metadata: { sent: emailsSent.length, skipped, failed: failed.length },
        });
      } catch (activityError) {
        logError(
          { route: "POST /api/production/talent-callsheets/[id]/send (activity)" },
          activityError,
        );
      }
      // Per-Person fan-out: one Activity row per cast member who received the
      // email so the talent call sheet shows up on each cast member's contact
      // card in the Activity timeline.
      try {
        const sentSet = new Set(emailsSent.map((e) => e.toLowerCase()));
        const description = `Sent talent call sheet for ${dateStr}`;
        const perPerson = targetRows
          .filter((r) => sentSet.has(r.email.toLowerCase()) && r.castMemberId)
          .map((r) => ({
            type: "email_sent" as const,
            description,
            projectId: callSheet.project.id,
            castMemberId: r.castMemberId as string,
            metadata: { talentCallSheetId: id },
            tenantId: callSheet.project.tenantId,
          }));
        if (perPerson.length > 0) {
          await prisma.activity.createMany({ data: perPerson });
        }
      } catch (fanOutError) {
        logError(
          { route: "POST /api/production/talent-callsheets/[id]/send (fan-out)" },
          fanOutError,
        );
      }
    }

    return NextResponse.json({
      sent: emailsSent.length,
      failed: failed.length,
      skipped,
      emails: emailsSent,
    });
  } catch (error) {
    logError(
      { route: "POST /api/production/talent-callsheets/[id]/send" },
      error,
    );
    return NextResponse.json({ error: "Failed to send emails" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
