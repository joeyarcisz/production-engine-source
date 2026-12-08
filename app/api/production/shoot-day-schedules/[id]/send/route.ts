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
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";

// PE seam: from-addresses are tenant data (TenantConfig.resendSenderEmail)
// or the platform default (env PE_MAIL_FROM) - never GLM mailbox literals.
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
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await authorizeRequest();
  if (denied) return denied;

  const rateCheck = await rateLimitGuard(RATE_LIMITS.bulkEmail);
  if (rateCheck.blocked) return rateCheck.response;

  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const customMessage: string | undefined = body.message;

    // Fetch schedule with project + scheduleDay for email copy
    const schedule = await prisma.shootDaySchedule.findFirst({
      where: { id },
      include: {
        project: {
          select: {
            id: true,
            // PE seam: donor Project.title is Project.name in the twin.
            name: true,
            clientName: true,
            projectCrew: {
              include: {
                crewMember: { select: { id: true, name: true, email: true } },
              },
            },
            projectCasts: {
              include: {
                castMember: { select: { id: true, name: true, email: true } },
              },
            },
          },
        },
        scheduleDay: {
          select: {
            id: true,
            date: true,
            startTime: true,
            wrapTime: true,
            locationName: true,
          },
        },
      },
    });

    if (!schedule) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // Before a link is minted: a closed job's schedule goes out to no one.
    const closedError = await refuseIfProjectClosed(schedule.project.id, "send the day schedule");
    if (closedError) return closedError;
    const projectTitle = schedule.project.name;

    // Collect recipients: crew + cast with emails, deduplicated by email address
    type Recipient = { name: string; email: string };
    const seen = new Set<string>();
    const recipients: Recipient[] = [];

    for (const pc of schedule.project.projectCrew) {
      const email = pc.crewMember?.email;
      if (email && !seen.has(email)) {
        seen.add(email);
        recipients.push({ name: pc.name, email });
      }
    }

    for (const pcast of schedule.project.projectCasts) {
      const email = pcast.castMember?.email;
      if (email && !seen.has(email)) {
        seen.add(email);
        recipients.push({ name: pcast.castMember!.name, email });
      }
    }

    const totalContacts =
      schedule.project.projectCrew.length + schedule.project.projectCasts.length;
    const skipped = totalContacts - recipients.length;

    if (recipients.length === 0) {
      return NextResponse.json({ sent: 0, skipped, emails: [] });
    }

    const resendApiKey = process.env.RESEND_API_KEY;
    if (!resendApiKey) {
      return NextResponse.json(
        { error: "Email service not configured" },
        { status: 503 }
      );
    }

    // PE seam: sender identity + brand block are TenantConfig data.
    const mailConfig = await prisma.tenantConfig.findFirst({
      select: { companyName: true, resendSenderEmail: true, bccEmail: true },
    });
    const companyName = mailConfig?.companyName ?? "Production Engine";
    const mailFrom = mailConfig?.resendSenderEmail ?? PLATFORM_MAIL_FROM;
    const brand = await getWorkspaceBrand();

    // Ensure there's an active share token (90-day default)
    let shareToken = schedule.shareToken;
    if (!shareToken) {
      shareToken = generateShareToken();
      await prisma.shootDaySchedule.update({
        where: { id },
        data: {
          shareToken,
          shareExpiresAt: expiryFromOption("90d"),
        },
      });
    }
    const viewUrl = buildShareUrl("sds", shareToken, request);

    const dateStr = formatDateForEmail(
      schedule.scheduleDay.date,
      await getTenantTimeZone(),
    );
    const crewCall = schedule.scheduleDay.startTime
      ? formatTime(schedule.scheduleDay.startTime) ?? "TBD"
      : "TBD";
    const estWrap = schedule.scheduleDay.wrapTime
      ? formatTime(schedule.scheduleDay.wrapTime) ?? "TBD"
      : "TBD";
    const locationStr = schedule.scheduleDay.locationName ?? "TBD";

    const { isEmailAccepted, sendEmail } = await import("@/lib/resend-client");

    const sent: string[] = [];
    const failed: string[] = [];

    for (const recipient of recipients) {
      const firstName = escapeHtml(recipient.name.split(" ")[0]);

      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <div style="padding-bottom: 16px; margin-bottom: 24px;">
            ${renderEmailBrandHeader(brand)}
          </div>
          <div style="font-size: 15px; line-height: 1.7;">
            <p>Hi ${firstName},</p>
            <p>The shoot day schedule for <strong>${escapeHtml(projectTitle)}</strong> is attached.</p>
            <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Date</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(dateStr)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Crew Call</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(crewCall)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Est. Wrap</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(estWrap)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 12px 6px 0; color: #999; font-size: 11px; text-transform: uppercase; letter-spacing: 2px;">Location</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(locationStr)}</td>
              </tr>
            </table>
            ${
              customMessage
                ? `<p style="background: #f5f5f5; border-left: 3px solid #ccc; padding: 12px 16px; font-size: 14px; color: #444;">${escapeHtml(customMessage)}</p>`
                : ""
            }
            <div style="text-align: center; margin: 28px 0;">
              <a href="${viewUrl}" style="display: inline-block; background: #1a1a1a; color: #ffffff; text-decoration: none; padding: 14px 32px; font-size: 12px; letter-spacing: 2px; text-transform: uppercase; font-weight: bold;">View Schedule</a>
            </div>
            <p style="font-size: 13px; color: #666;">Tap the button above for the full timeline (production + talent) on your phone.</p>
          </div>
          <div style="border-top: 1px solid #ddd; margin-top: 32px; padding-top: 16px; font-size: 12px; color: #999;">
            <p style="margin: 0;">${escapeHtml(companyName)}</p>
          </div>
        </div>
      `;

      // sendEmail handles both throws and Resend's `{error}` return shape;
      // the previous direct-send pushed to `sent` even when Resend rejected
      // the address, inflating reported delivery to the producer.
      const result = await sendEmail(
        {
          from: mailFrom,
          to: recipient.email,
          // PE seam: the tenant's own oversight copy (TenantConfig.bccEmail).
          ...(mailConfig?.bccEmail ? { bcc: mailConfig.bccEmail } : {}),
          subject: `${projectTitle} Shoot Day Schedule: ${dateStr}`,
          html,
        },
        {
          route: `POST /api/production/shoot-day-schedules/[id]/send:${recipient.email}`,
        },
      );
      if (!isEmailAccepted(result)) {
        failed.push(recipient.email);
      } else {
        sent.push(recipient.email);
      }
    }

    if (sent.length === 0 && failed.length > 0) {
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

    if (sent.length > 0) {
      try {
        await logActivity({
          type: "email_sent",
          description: "Sent shoot day schedule",
          projectId: schedule.project.id,
          metadata: { sent: sent.length, skipped, failed: failed.length },
        });
      } catch (activityError) {
        logError({ route: "POST /api/production/shoot-day-schedules/[id]/send (activity)" }, activityError);
      }
    }

    return NextResponse.json({
      sent: sent.length,
      failed: failed.length,
      skipped,
      emails: sent,
    });
  } catch (error) {
    logError(
      { route: "POST /api/production/shoot-day-schedules/[id]/send" },
      error
    );
    return NextResponse.json({ error: "Failed to send emails" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
