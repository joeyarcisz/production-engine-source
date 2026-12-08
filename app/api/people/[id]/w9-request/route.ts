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

const RequestSchema = z.object({
  recipientEmail: z.string().email().optional().or(z.literal("")),
  sendEmail: z.boolean().optional(),
});

function serializeRequest(request: {
  id: string;
  token: string;
  status: W9RequestStatus;
  recipientEmail: string | null;
  lastEmailSentAt: Date | null;
  lastEmailProviderId: string | null;
  lastEmailError: string | null;
  expiresAt: Date | null;
  uploadedAt: Date | null;
  fileName: string | null;
}) {
  return {
    id: request.id,
    token: request.token,
    status: request.status,
    recipientEmail: request.recipientEmail,
    lastEmailSentAt: request.lastEmailSentAt?.toISOString() ?? null,
    lastEmailProviderId: request.lastEmailProviderId,
    lastEmailError: request.lastEmailError,
    expiresAt: request.expiresAt?.toISOString() ?? null,
    uploadedAt: request.uploadedAt?.toISOString() ?? null,
    fileName: request.fileName,
  };
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id } = await params;
    const parsed = RequestSchema.safeParse(
      await request.json().catch(() => ({})),
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid W-9 request payload" },
        { status: 400 },
      );
    }

    const person = await prisma.person.findFirst({
      where: { id, tenantId: user.tenantId, deletedAt: null },
      select: {
        id: true,
        tenantId: true,
        displayName: true,
        primaryEmail: true,
      },
    });
    if (!person) {
      return NextResponse.json({ error: "Person not found" }, { status: 404 });
    }

    const recipientEmail =
      parsed.data.recipientEmail?.trim() || person.primaryEmail?.trim() || null;
    if (parsed.data.sendEmail && !recipientEmail) {
      return NextResponse.json(
        { error: "Add an email before sending the W-9 request." },
        { status: 400 },
      );
    }

    const now = new Date();
    const reusable = await prisma.w9Request.findFirst({
      where: {
        tenantId: user.tenantId,
        personId: person.id,
        status: { in: [W9RequestStatus.REQUESTED, W9RequestStatus.VIEWED] },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: "desc" },
    });

    const w9Request = reusable
      ? await prisma.w9Request.update({
          where: { id: reusable.id },
          data: {
            recipientName: person.displayName,
            recipientEmail,
            expiresAt: reusable.expiresAt ?? makeW9RequestExpiresAt(now),
          },
        })
      : await prisma.w9Request.create({
          data: {
            tenantId: user.tenantId,
            personId: person.id,
            status: W9RequestStatus.REQUESTED,
            recipientName: person.displayName,
            recipientEmail,
            requestedByUserId: user.id,
            requestedByName: user.name,
            expiresAt: makeW9RequestExpiresAt(now),
          },
        });

    const origin = new URL(request.url).origin;
    const url = buildW9UploadUrl(origin, w9Request.token);
    let sent = false;
    let emailId: string | null = null;
    let emailError: string | null = null;
    let acceptedAt: Date | null = null;

    if (parsed.data.sendEmail && recipientEmail) {
      const config = await prisma.tenantConfig.findFirst({
        select: { companyName: true },
      });
      const companyName = config?.companyName ?? "Production Engine";
      const sentResult = await sendEmail(
        {
          from: W9_FROM,
          to: recipientEmail,
          ...buildW9RequestEmail({ recipientName: person.displayName, companyName, url }),
        },
        { route: "POST /api/people/[id]/w9-request", ref: { kind: "w9Request", id: w9Request.id } },
      );
      emailId = sentResult.id;
      emailError = sentResult.error;
      sent = isEmailAccepted(sentResult);
      acceptedAt = sent ? new Date() : null;

      await prisma.w9Request.update({
        where: { id: w9Request.id },
        data: {
          lastEmailSentAt: sent ? acceptedAt : null,
          // A fresh ask restarts the reminder clock (lib/w9-reminders).
          ...(sent ? { reminderCount: 0, lastReminderAt: null } : {}),
          lastEmailRecipient: recipientEmail,
          lastEmailProviderId: emailId,
          lastEmailError: emailError,
        },
      });

      if (!sent) {
        return NextResponse.json(
          {
            error:
              "The email could not be sent. Copy the W-9 link and send it directly, or try again.",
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
          : `Created W-9 request for ${person.displayName}`,
        tenantId: user.tenantId,
        metadata: {
          personId: person.id,
          w9RequestId: w9Request.id,
        },
      });
    } catch (activityError) {
      logError(
        { route: "POST /api/people/[id]/w9-request (activity)" },
        activityError,
      );
    }

    const refreshed = await prisma.w9Request.findFirstOrThrow({
      where: { id: w9Request.id },
      select: {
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
      },
    });

    return NextResponse.json({
      request: serializeRequest(refreshed),
      url,
      sent,
      emailId,
      acceptedAt: acceptedAt?.toISOString() ?? null,
    });
  } catch (error) {
    logError({ route: "POST /api/people/[id]/w9-request" }, error);
    return NextResponse.json(
      { error: "Failed to create W-9 request" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
