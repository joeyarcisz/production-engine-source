import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { W9RequestStatus } from "@prisma/client";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  emailDeliveryFailureStatus,
  isEmailAccepted,
  sendEmail,
} from "@/lib/resend-client";
import { buildW9RequestEmail, W9_FROM } from "@/lib/w9-request-email";
import { buildW9UploadUrl, makeW9RequestExpiresAt } from "@/lib/w9-requests";

/**
 * Ask a vendor for their W-9: the vendor twin of POST
 * /api/people/[id]/w9-request. Same public upload link (/w9/[token]), same
 * reminder cron, same email. The upload marks Vendor.w9OnFile, which 1099 prep
 * reads (lib/tax-1099.ts).
 */

const RequestSchema = z.object({
  recipientEmail: z.string().email().optional().or(z.literal("")),
  sendEmail: z.boolean().optional(),
});

const REQUEST_SELECT = {
  id: true,
  token: true,
  status: true,
  recipientEmail: true,
  lastEmailSentAt: true,
  lastEmailProviderId: true,
  lastEmailError: true,
  expiresAt: true,
  uploadedAt: true,
  fileName: true,
} as const;

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id } = await params;
    const parsed = RequestSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid W-9 request payload" }, { status: 400 });
    }

    const vendor = await prisma.vendor.findFirst({
      where: { id, tenantId: user.tenantId },
      select: { id: true, name: true, contactName: true, email: true },
    });
    if (!vendor) {
      return NextResponse.json({ error: "Vendor not found" }, { status: 404 });
    }

    const recipientEmail = parsed.data.recipientEmail?.trim() || vendor.email?.trim() || null;
    if (parsed.data.sendEmail && !recipientEmail) {
      return NextResponse.json(
        { error: "Add an email before sending the W-9 request." },
        { status: 400 },
      );
    }
    const recipientName = vendor.contactName?.trim() || vendor.name;

    const now = new Date();
    const reusable = await prisma.w9Request.findFirst({
      where: {
        tenantId: user.tenantId,
        vendorId: vendor.id,
        status: { in: [W9RequestStatus.REQUESTED, W9RequestStatus.VIEWED] },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: "desc" },
    });

    const w9Request = reusable
      ? await prisma.w9Request.update({
          where: { id: reusable.id },
          data: {
            recipientName,
            recipientEmail,
            expiresAt: reusable.expiresAt ?? makeW9RequestExpiresAt(now),
          },
        })
      : await prisma.w9Request.create({
          data: {
            tenantId: user.tenantId,
            vendorId: vendor.id,
            status: W9RequestStatus.REQUESTED,
            recipientName,
            recipientEmail,
            requestedByUserId: user.id,
            requestedByName: user.name,
            expiresAt: makeW9RequestExpiresAt(now),
          },
        });

    const url = buildW9UploadUrl(new URL(request.url).origin, w9Request.token);
    let sent = false;
    let emailId: string | null = null;
    let acceptedAt: Date | null = null;

    if (parsed.data.sendEmail && recipientEmail) {
      const config = await prisma.tenantConfig.findFirst({ select: { companyName: true } });
      const companyName = config?.companyName ?? "Production Engine";
      const sentResult = await sendEmail(
        {
          from: W9_FROM,
          to: recipientEmail,
          ...buildW9RequestEmail({ recipientName, companyName, url }),
        },
        { route: "POST /api/vendors/[id]/w9-request", ref: { kind: "w9Request", id: w9Request.id } },
      );
      emailId = sentResult.id;
      sent = isEmailAccepted(sentResult);
      acceptedAt = sent ? new Date() : null;

      await prisma.w9Request.update({
        where: { id: w9Request.id },
        data: {
          lastEmailSentAt: sent ? acceptedAt : null,
          ...(sent ? { reminderCount: 0, lastReminderAt: null } : {}),
          lastEmailRecipient: recipientEmail,
          lastEmailProviderId: emailId,
          lastEmailError: sentResult.error,
        },
      });

      if (!sent) {
        return NextResponse.json(
          {
            error: "The email could not be sent. Copy the W-9 link and send it directly, or try again.",
            url,
          },
          { status: emailDeliveryFailureStatus(sentResult) },
        );
      }
    }

    try {
      await logActivity({
        type: parsed.data.sendEmail ? "email_sent" : "created",
        description: parsed.data.sendEmail
          ? `Sent W-9 request to ${recipientEmail}`
          : `Created W-9 request for ${vendor.name}`,
        tenantId: user.tenantId,
        metadata: { vendorId: vendor.id, w9RequestId: w9Request.id },
      });
    } catch (activityError) {
      logError({ route: "POST /api/vendors/[id]/w9-request (activity)" }, activityError);
    }

    const refreshed = await prisma.w9Request.findFirstOrThrow({
      where: { id: w9Request.id },
      select: REQUEST_SELECT,
    });

    return NextResponse.json({
      request: {
        ...refreshed,
        lastEmailSentAt: refreshed.lastEmailSentAt?.toISOString() ?? null,
        expiresAt: refreshed.expiresAt?.toISOString() ?? null,
        uploadedAt: refreshed.uploadedAt?.toISOString() ?? null,
      },
      url,
      sent,
      emailId,
      acceptedAt: acceptedAt?.toISOString() ?? null,
    });
  } catch (error) {
    logError({ route: "POST /api/vendors/[id]/w9-request" }, error);
    return NextResponse.json({ error: "Failed to create W-9 request" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
