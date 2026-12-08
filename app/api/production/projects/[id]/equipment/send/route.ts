import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { generateEquipmentPDF } from "@/lib/equipment-pdf";
import { withTenantRoute } from "@/lib/route-tenant";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { renderEmailBrandHeader } from "@/lib/email-brand-header";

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
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    return NextResponse.json({ error: "Email service not configured" }, { status: 503 });
  }

  try {
    const { id } = await params;
    const ownershipError = await assertProjectTenant(id, auth.tenantId);
    if (ownershipError) return ownershipError;
    const body = await request.json().catch(() => ({}));
    const crewMemberIds: string[] = Array.isArray(body.crewMemberIds) ? body.crewMemberIds : [];

    if (crewMemberIds.length === 0) {
      return NextResponse.json({ error: "No crew members selected" }, { status: 400 });
    }

    // Fetch the project for context
    const [project, config] = await Promise.all([prisma.project.findFirst({
      where: { id },
      select: { id: true, name: true },
    }), prisma.tenantConfig.findFirst({ select: { companyName: true, resendSenderEmail: true, replyToEmail: true, bccEmail: true } })]);

    if (!project) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Fetch the selected project crew members with email addresses
    const projectCrewList = await prisma.projectCrew.findMany({
      where: {
        projectId: id,
        id: { in: crewMemberIds },
      },
      include: {
        crewMember: { select: { email: true } },
      },
    });

    const recipients = projectCrewList
      .map((pc) => ({
        name: pc.name,
        role: pc.role,
        email: pc.crewMember?.email ?? null,
      }))
      .filter((r): r is { name: string; role: string; email: string } => !!r.email);

    const skipped = crewMemberIds.length - recipients.length;

    if (recipients.length === 0) {
      return NextResponse.json({ sent: 0, skipped, emails: [] });
    }

    const brand = await getWorkspaceBrand();

    // Generate PDF
    const pdf = await generateEquipmentPDF(id);
    if (!pdf) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    const { buffer, filename } = pdf;

    const { isEmailAccepted, sendEmail } = await import("@/lib/resend-client");

    const emailsSent: string[] = [];
    const failed: string[] = [];

    for (const recipient of recipients) {
      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
          <div style="padding-bottom: 16px; margin-bottom: 24px;">
            ${renderEmailBrandHeader(brand)}
          </div>
          <div style="font-size: 15px; line-height: 1.7;">
            <p>Hi ${escapeHtml(recipient.name.split(" ")[0])},</p>
            <p>The equipment manifest for <strong>${escapeHtml(project.name)}</strong> is attached.</p>
            <p style="font-size: 13px; color: #666;">Please review the equipment list and reach out if you have any questions.</p>
          </div>
          <div style="border-top: 1px solid #ddd; margin-top: 32px; padding-top: 16px; font-size: 12px; color: #999;">
            <p style="margin: 0;">${escapeHtml(config?.companyName || "Production Engine")}</p>
          </div>
        </div>
      `;

      // sendEmail handles both throws and Resend's `{error}` return shape;
      // the previous direct-send pushed the email into emailsSent even when
      // Resend rejected the address, inflating reported delivery counts.
      const result = await sendEmail(
        {
          from: config?.resendSenderEmail || process.env.PE_MAIL_FROM || "",
          to: recipient.email,
          subject: `${project.name}: Equipment Manifest`,
          html,
          ...(config?.replyToEmail ? { replyTo: config.replyToEmail } : {}),
          ...(config?.bccEmail ? { bcc: config.bccEmail } : {}),
          attachments: [
            {
              filename,
              content: Buffer.from(buffer),
            },
          ],
        },
        {
          route: `POST /api/production/projects/[id]/equipment/send:${recipient.email}`,
        },
      );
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

    return NextResponse.json({
      sent: emailsSent.length,
      failed: failed.length,
      skipped,
      emails: emailsSent,
    });
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/equipment/send" }, error);
    return NextResponse.json({ error: "Failed to send emails" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
