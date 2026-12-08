/**
 * Send (or re-send) the availability request for one Crew & Pay roster line.
 *
 * Idempotent per ProjectCrew row: the ledger has a unique (tenantId,
 * projectCrewId), so a re-send updates the existing row and keeps the same
 * token and the same view and answer history. The terms are re-snapshotted on
 * every send, because the producer may have edited the rate between asks and
 * the page has to show what was offered on the latest one.
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import {
  emailDeliveryFailureStatus,
  isEmailAccepted,
  sendEmail,
} from "@/lib/resend-client";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { generatePublicToken } from "@/lib/tokens";
import { buildShareUrl } from "@/lib/share-tokens";
import { buildAvailabilityEmail } from "@/lib/crew-availability";
import { serializeAvailabilityRequest } from "@/lib/crew-availability-view";
import { getWorkspaceBrand } from "@/lib/tenant-branding";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; crewId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  const rateCheck = await rateLimitGuard(RATE_LIMITS.emailSend);
  if (rateCheck.blocked) return rateCheck.response;

  try {
    const { id: projectId, crewId } = await params;
    const body = (await request.json().catch(() => ({}))) as {
      email?: unknown;
      message?: unknown;
    };

    // Tenant ownership is checked on the project, which is the row that carries
    // tenantId. ProjectCrew is scoped too, but we still join through the
    // project so a trusted crewId cannot reach across jobs.
    const project = await prisma.project.findFirst({
      where: { id: projectId, tenantId: user.tenantId },
      select: {
        id: true,
        tenantId: true,
        name: true,
        clientName: true,
        startDate: true,
        endDate: true,
        shootLocation: true,
      },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const crew = await prisma.projectCrew.findFirst({
      where: { id: crewId, projectId: project.id, tenantId: project.tenantId },
      include: {
        crewMember: { select: { id: true, email: true, phone: true } },
        availabilityRequest: { select: { id: true, token: true } },
      },
    });
    if (!crew) {
      return NextResponse.json({ error: "Crew member not found" }, { status: 404 });
    }

    // Where to send. An explicit address in the body wins (the producer typing
    // one in for a manually-added roster line who has no directory record),
    // then the linked crew member's address.
    const overrideEmail =
      typeof body.email === "string" ? body.email.trim() : "";
    const email = overrideEmail || crew.crewMember?.email || "";
    if (!email.includes("@")) {
      return NextResponse.json(
        {
          error:
            "No email on file for this crew member. Add one to their crew record, or pass one with the request.",
        },
        { status: 400 },
      );
    }

    const message =
      typeof body.message === "string" ? body.message.trim().slice(0, 1000) || null : null;

    const token = crew.availabilityRequest?.token ?? generatePublicToken();
    const url = buildShareUrl("/avail", token, request);

    const mailConfig = await prisma.tenantConfig.findFirst({
      where: { tenantId: project.tenantId },
      select: {
        companyName: true,
        resendSenderEmail: true,
        replyToEmail: true,
        bccEmail: true,
      },
    });
    const workspaceName = mailConfig?.companyName?.trim() || "Production Engine";
    const from = mailConfig?.resendSenderEmail?.trim() || PLATFORM_MAIL_FROM;
    const replyTo = mailConfig?.replyToEmail?.trim() || undefined;
    const bcc = mailConfig?.bccEmail?.trim() || undefined;
    const brand = await getWorkspaceBrand();

    const snapshot = {
      crewMemberId: crew.crewMemberId,
      name: crew.name,
      email,
      emailLower: email.toLowerCase(),
      phone: crew.crewMember?.phone ?? null,
      role: crew.role,
      dayRateCents: crew.dayRateCents,
      kitFeeCents: crew.kitFeeCents,
      startDate: project.startDate,
      endDate: project.endDate,
      locationName: project.shootLocation,
      message,
    };

    const record = await prisma.crewAvailabilityRequest.upsert({
      where: { projectCrewId: crew.id },
      create: {
        tenantId: project.tenantId,
        projectId: project.id,
        projectCrewId: crew.id,
        token,
        ...snapshot,
      },
      update: {
        ...snapshot,
        // A re-send un-revokes: the producer asking again means the link is live.
        revokedAt: null,
      },
    });

    const dayRateDollars = crew.dayRateCents != null ? crew.dayRateCents / 100 : null;
    const kitFeeDollars = crew.kitFeeCents != null ? crew.kitFeeCents / 100 : null;

    const { subject, html, text } = buildAvailabilityEmail({
      name: crew.name,
      role: crew.role,
      projectTitle: project.name,
      clientName: project.clientName,
      locationName: project.shootLocation,
      startDate: project.startDate,
      endDate: project.endDate,
      dayRate: dayRateDollars,
      kitFee: kitFeeDollars,
      message,
      url,
      workspaceName,
      brand,
    });

    const sent = await sendEmail(
      {
        from,
        to: email,
        subject,
        html,
        text,
        replyTo,
        bcc,
      },
      {
        route: "POST /api/production/projects/[id]/crew/[crewId]/availability",
      },
    );

    const accepted = isEmailAccepted(sent);
    const updated = await prisma.crewAvailabilityRequest.update({
      where: { id: record.id },
      data: {
        emailStatus: accepted ? "sent" : "failed",
        emailProviderId: sent.id,
        emailSentAt: accepted ? new Date() : record.emailSentAt,
        emailError: sent.error,
        emailAttempts: { increment: 1 },
      },
    });

    if (accepted) {
      try {
        await logActivity({
          type: "email_sent",
          description: `Availability request sent to ${crew.name} (${crew.role}) for ${project.name}`,
          projectId: project.id,
          crewMemberId: crew.crewMemberId ?? undefined,
          tenantId: project.tenantId,
        });
      } catch (activityError) {
        logError(
          {
            route:
              "POST /api/production/projects/[id]/crew/[crewId]/availability (activity)",
          },
          activityError,
        );
      }
    }

    return NextResponse.json(
      {
        request: serializeAvailabilityRequest(updated, url),
        emailError: sent.error,
      },
      { status: accepted ? 200 : emailDeliveryFailureStatus(sent) },
    );
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/crew/[crewId]/availability" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * Revoke the link. Used when a producer replaces a crew member after asking:
 * the ledger row and its history stay, but the page stops resolving.
 */
async function DELETE_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string; crewId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  try {
    const { id: projectId, crewId } = await params;
    const project = await prisma.project.findFirst({
      where: { id: projectId, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const existing = await prisma.crewAvailabilityRequest.findFirst({
      where: { projectCrewId: crewId, projectId: project.id },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "No request to revoke" }, { status: 404 });
    }

    await prisma.crewAvailabilityRequest.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError(
      { route: "DELETE /api/production/projects/[id]/crew/[crewId]/availability" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const DELETE = withTenantRoute(DELETE_inner);
