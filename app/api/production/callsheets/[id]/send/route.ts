/**
 * Email a call sheet's share URL to everyone on the crew list. No more PDF
 * attachment: crew get a link that works on their phone, clicks through to
 * /cs/[token] which is the public HTML viewer.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { enqueueWebhookEventSafely } from "@/lib/webhooks";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logActivity } from "@/lib/activity";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { generateShareToken, buildShareUrl, expiryFromOption } from "@/lib/share-tokens";
import { formatTime } from "@/lib/printable-helpers";
import {
  CALL_SHEET_RECIPIENT_SOURCE_INCLUDE,
  syncCallSheetRecipients,
} from "@/lib/call-sheet-recipients";
import { getCallSheetSendPreview } from "@/lib/call-sheet-send-preview";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";

// PE seam: from-addresses are tenant data (TenantConfig.resendSenderEmail)
// with a PLATFORM fallback; never a hardcoded mailbox.
const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

// The workspace's wall-clock day, not the server's and not UTC. Shoot dates
// are stored at noon UTC, so a UTC render is already tomorrow for a workspace
// far enough east and crew would read the wrong day in their inbox.
function formatDateForEmail(isoDate: string, timeZone: string): string {
  const d = new Date(isoDate);
  return d.toLocaleDateString("en-US", {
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

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  try {
    const { id } = await params;
    const preview = await getCallSheetSendPreview(id);
    if (!preview) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(preview);
  } catch (error) {
    logError({ route: "GET /api/production/callsheets/[id]/send" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  const rateCheck = await rateLimitGuard(RATE_LIMITS.bulkEmail);
  if (rateCheck.blocked) return rateCheck.response;

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));

    if (!body.confirm) {
      return NextResponse.json(
        { error: "Pass { confirm: true } to send" },
        { status: 400 },
      );
    }

    const callSheet = await prisma.callSheet.findFirst({
      where: { id },
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true, clientName: true } },
        // Crew + key contacts + cast: everyone working the day. The recipient
        // derivation lives in lib/call-sheet-recipients so this route and the
        // producer status view agree on exactly who is on the sheet.
        ...CALL_SHEET_RECIPIENT_SOURCE_INCLUDE,
      },
    });

    if (!callSheet) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // Before the recipient ledger syncs or a link is minted: a closed job's
    // call sheet goes out to no one.
    const closedError = await refuseIfProjectClosed(callSheet.project.id, "send this call sheet");
    if (closedError) return closedError;

    // PE seam: donor Project.title is Project.name here (module 3).
    const projectTitle = callSheet.project.name;

    // Sync the per-recipient ledger (idempotent by callSheetId + emailLower) and
    // get back the rows, each with its own token and delivery-tracking columns.
    // Recipient derivation + dedupe live in lib/call-sheet-recipients so this
    // route and the producer status view never disagree on who is on the sheet.
    const recipientRows = await syncCallSheetRecipients(callSheet);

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

    // "skipped" = source rows with no emailable address (cannot be sent to).
    // Computed from the raw sources, NOT (total - deduped), so a person who is
    // both a crew and a cast row is not miscounted as skipped. A single-recipient
    // resend skips nobody.
    const skipped = onlyRecipientId
      ? 0
      : callSheet.crewCalls.filter((c) => !c.crewMember?.email).length +
        callSheet.keyContacts.filter((kc) => !kc.email).length +
        callSheet.castCalls.filter((cc) => !cc.castMember?.email).length;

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
    // expiry on send. Recipient links inherit this expiry, so refreshing every
    // send guarantees a freshly-sent sheet is never born expired (re-sending a
    // sheet first sent >90 days ago previously produced already-expired links).
    const shareToken = callSheet.shareToken ?? generateShareToken();
    await prisma.callSheet.update({
      where: { id },
      data: { shareToken, shareExpiresAt: expiryFromOption("90d") },
    });
    const dateStr = formatDateForEmail(
      callSheet.shootDate.toISOString(),
      await getTenantTimeZone(),
    );
    const callTimeStr = formatTime(callSheet.callTime) ?? "";
    const locationStr = callSheet.locationName || "TBD";

    const { isEmailAccepted, sendEmail } = await import("@/lib/resend-client");

    const emailsSent: string[] = [];
    const failed: string[] = [];

    for (const recipient of targetRows) {
      // Each recipient gets THEIR OWN link, not the shared sheet token, so the
      // landing page can lead with their call time + a one-tap Confirm.
      const viewUrl = buildShareUrl("cs", recipient.token, request);
      const personalCallStr = formatTime(recipient.personalCall ?? callSheet.callTime) ?? "";
      const isPersonal = personalCallStr !== callTimeStr;
      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <div style="padding-bottom: 16px; margin-bottom: 24px;">
            ${renderEmailBrandHeader(brand)}
          </div>
          <div style="font-size: 15px; line-height: 1.7;">
            <p>Hi ${escapeHtml(recipient.name.split(" ")[0])},</p>
            <p>Your call sheet for <strong>${escapeHtml(projectTitle)}</strong>:</p>
            <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Date</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(dateStr)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">${isPersonal ? "Your Call" : "Call Time"}</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(personalCallStr)}${isPersonal ? ` <span style="color:#999; font-weight:400; font-size:12px;">(General call ${escapeHtml(callTimeStr)})</span>` : ""}</td>
              </tr>
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Location</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(locationStr)}</td>
              </tr>
            </table>
            <div style="text-align: center; margin: 28px 0;">
              <a href="${viewUrl}" style="display: inline-block; background: #1a1a1a; color: #ffffff; text-decoration: none; padding: 14px 32px; font-size: 12px; letter-spacing: 2px; text-transform: uppercase; font-weight: bold;">View Call Sheet</a>
            </div>
            <p style="font-size: 13px; color: #666;">Tap the button above to view the full crew list, schedule, and location details on your phone.</p>
          </div>
          <div style="border-top: 1px solid #ddd; margin-top: 32px; padding-top: 16px; font-size: 12px; color: #999;">
            <p style="margin: 0;">${escapeHtml(companyName)}</p>
          </div>
        </div>
      `;

      // sendEmail handles both thrown errors AND Resend's `{error}` return
      // shape; the previous direct-send only caught throws, so a bounced
      // address or suppression-list rejection still landed in emailsSent
      // and the producer was told the crew got their call sheet.
      const result = await sendEmail(
        {
          from: mailConfig?.resendSenderEmail ?? PLATFORM_MAIL_FROM,
          to: recipient.email,
          ...(mailConfig?.bccEmail ? { bcc: mailConfig.bccEmail } : {}),
          subject: `${projectTitle} Call Sheet: ${dateStr}`,
          html,
        },
        {
          route: `POST /api/production/callsheets/[id]/send:${recipient.email}`,
        },
      );
      // Record per-recipient delivery status on the ledger row. This is the
      // foundation of the "who has not confirmed / who bounced" view: a send
      // failure flips the row to `failed`, so it can never be silently counted
      // as delivered. Webhook events later upgrade `sent` to `delivered`.
      try {
        await prisma.callSheetRecipient.update({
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
          { route: "POST /api/production/callsheets/[id]/send (status)" },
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

    // Sheet-level distribution tracking + project/per-person Activity fire only
    // on a full send, not on a single-recipient resend: a chase-resend must not
    // re-bump sentCount or duplicate the project + per-person timeline rows. The
    // per-recipient delivery status (in the loop above) still records the resend.
    if (!onlyRecipientId && emailsSent.length > 0) {
      // Phase 2 PR I: track distribution on the call sheet itself.
      try {
        await prisma.callSheet.update({
          where: { id },
          data: {
            lastSentAt: new Date(),
            sentCount: { increment: emailsSent.length },
          },
        });
      } catch (trackError) {
        logError(
          { route: "POST /api/production/callsheets/[id]/send (track)" },
          trackError,
        );
      }
      try {
        await logActivity({
          type: "email_sent",
          description: `Sent call sheet link for ${dateStr}`,
          projectId: callSheet.project.id,
          metadata: { sent: emailsSent.length, skipped, failed: failed.length },
        });
      } catch (activityError) {
        logError(
          { route: "POST /api/production/callsheets/[id]/send (activity)" },
          activityError,
        );
      }
      // RM Phase 1.5: per-Person fan-out. One Activity row per recipient
      // whose projection FK is known, so this email shows up on each
      // crew/cast member's contact card in the Activity timeline.
      // Key-contact recipients (no projection FK) are intentionally
      // excluded; they remain captured by the project-level row above.
      try {
        const sentSet = new Set(emailsSent.map((e) => e.toLowerCase()));
        const perPerson: Array<{
          type: "email_sent";
          description: string;
          projectId: string;
          crewMemberId?: string;
          castMemberId?: string;
          metadata: { callSheetId: string };
          tenantId: string;
        }> = [];
        const description = `Sent call sheet for ${dateStr}`;
        // PE seam: donor hardcoded its tenant id; the twin stamps the scoped tenant.
        const { tenantId } = requireTenant();
        for (const r of targetRows) {
          if (!sentSet.has(r.email.toLowerCase())) continue;
          if (r.crewMemberId) {
            perPerson.push({
              type: "email_sent",
              description,
              projectId: callSheet.project.id,
              crewMemberId: r.crewMemberId,
              metadata: { callSheetId: id },
              tenantId,
            });
          } else if (r.castMemberId) {
            perPerson.push({
              type: "email_sent",
              description,
              projectId: callSheet.project.id,
              castMemberId: r.castMemberId,
              metadata: { callSheetId: id },
              tenantId,
            });
          }
        }
        if (perPerson.length > 0) {
          await prisma.activity.createMany({ data: perPerson });
        }
      } catch (fanOutError) {
        logError(
          { route: "POST /api/production/callsheets/[id]/send (fan-out)" },
          fanOutError,
        );
      }
      await enqueueWebhookEventSafely("call_sheet_sent", {
        summary: `Call sheet for ${callSheet.project.name} (${dateStr}) sent to ${emailsSent.length} ${emailsSent.length === 1 ? "person" : "people"}`,
        data: {
          callSheetId: id,
          projectId: callSheet.project.id,
          projectName: callSheet.project.name,
          shootDate: dateStr,
          sent: emailsSent.length,
          failed: failed.length,
          skipped,
        },
      });
    }

    return NextResponse.json({
      sent: emailsSent.length,
      failed: failed.length,
      skipped,
      emails: emailsSent,
    });
  } catch (error) {
    logError({ route: "POST /api/production/callsheets/[id]/send" }, error);
    return NextResponse.json({ error: "Failed to send emails" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
