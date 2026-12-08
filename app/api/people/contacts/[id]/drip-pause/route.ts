import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Admin-side "Stop the drip" affordance.
 *
 * POST sets `dripPausedAt = NOW()` and `dripPauseReason = "manual_reply"`
 * on a Contact, optionally flipping `doNotContact = true` when the body
 * carries `{ doNotContact: true }`. The cron treats both as terminal:
 * paused sequences never resume on their own.
 *
 * Admin-only. Sample call from the producer UI:
 *
 *   await fetch(`/api/people/contacts/${id}/drip-pause`, {
 *     method: "POST",
 *     headers: { "Content-Type": "application/json" },
 *     body: JSON.stringify({ doNotContact: false }),
 *   });
 */
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { trackServerEvent } from "@/lib/server-analytics";
import { Events } from "@/lib/analytics-events";
import { resumeDripCancel } from "@/lib/workflows/resume-drip-cancel";


async function POST_inner(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  let body: { doNotContact?: boolean } = {};
  try {
    body = (await req.json()) as { doNotContact?: boolean };
  } catch {
    // No body / invalid JSON. Treat as default { doNotContact: false }.
  }
  const markDoNotContact = body.doNotContact === true;

  try {
    const contact = await prisma.contact.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        email: true,
        dripSequence: true,
        dripLastStep: true,
        dripPausedAt: true,
        doNotContact: true,
        tenantId: true,
      },
    });
    if (!contact) {
      return NextResponse.json(
        { error: "Contact not found" },
        { status: 404 },
      );
    }
    if (contact.dripPausedAt && contact.doNotContact === markDoNotContact) {
      return NextResponse.json({ ok: true, alreadyPaused: true });
    }

    await prisma.contact.update({
      where: { id: contact.id },
      data: {
        dripPausedAt: contact.dripPausedAt ?? new Date(),
        dripPauseReason: "manual_reply",
        ...(markDoNotContact ? { doNotContact: true } : {}),
      },
    });
    await resumeDripCancel(contact.id, "manual_reply");

    await logActivity({
      type: "note",
      description: markDoNotContact
        ? "Drip paused (do-not-contact set)"
        : "Drip paused manually",
      contactId: contact.id,
      tenantId: contact.tenantId,
      metadata: {
        source: "admin_drip_pause",
        dripSequence: contact.dripSequence,
        dripLastStepAtPause: contact.dripLastStep,
        suppressionReason: "manual_reply",
        doNotContactSet: markDoNotContact,
      },
    });

    if (contact.email) {
      trackServerEvent(
        Events.EMAIL_DRIP_STOPPED,
        { distinctId: contact.email ?? contact.id, tenantId: auth.tenantId },
        {
          dripSequence: contact.dripSequence ?? null,
          dripStep: contact.dripLastStep,
          suppressionReason: "manual_reply",
          contactId: contact.id,
          source: "admin_drip_pause",
        },
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    logError({ route: "POST /api/people/contacts/[id]/drip-pause" }, err);
    return NextResponse.json(
      { error: "Failed to pause drip" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
