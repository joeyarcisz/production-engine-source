import { withTenantRoute } from "@/lib/route-tenant";
/**
 * Crew-intake review: mark a crew-profile submission as reviewed.
 *
 * Sets Person.crewIntakeReviewedAt = now, which clears the person from the
 * /admin/people "new crew profiles" banner and the /admin/people/intake
 * review list (crew-intake-completion loop, item 6). A later re-submission
 * re-stamps crewIntakeSubmittedAt and re-flags them; we never clear the
 * review timestamp here.
 */
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logPersonTouch } from "@/lib/people/log-touch";
import { logError } from "@/lib/logger";
import { trackServerEvent } from "@/lib/server-analytics";
import { Events } from "@/lib/analytics-events";

async function POST_inner(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;
  const { id } = await params;

  const person = await prisma.person.findFirst({
    where: { id },
    select: {
      id: true,
      tenantId: true,
      displayName: true,
      deletedAt: true,
      crewIntakeSubmittedAt: true,
    },
  });
  if (!person) {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  }
  if (person.tenantId !== user.tenantId) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  if (person.deletedAt) {
    return NextResponse.json({ ok: false, error: "Archived" }, { status: 410 });
  }
  if (!person.crewIntakeSubmittedAt) {
    return NextResponse.json(
      { ok: false, error: "No crew-intake submission to review" },
      { status: 400 },
    );
  }

  try {
    await prisma.person.update({
      where: { id },
      data: { crewIntakeReviewedAt: new Date() },
    });
  } catch (err) {
    logError(
      { route: "POST /api/people/[id]/crew-intake-review" },
      err instanceof Error ? err : new Error(String(err)),
    );
    return NextResponse.json(
      { ok: false, error: "Failed to mark reviewed" },
      { status: 500 },
    );
  }

  // The review is durably saved. The signals below are best-effort and must
  // NOT turn a saved review into a 500 (which would show the producer a false
  // per-row error and drop the funnel event).
  trackServerEvent(
    Events.CREW_PROFILE_REVIEWED,
    { distinctId: user.id, tenantId: user.tenantId },
    { source: "crew_profile_form" },
  );
  try {
    await logPersonTouch({
      personId: id,
      tenantId: user.tenantId,
      type: "updated",
      description: "Crew intake reviewed",
      metadata: { source: "crew_profile_form", action: "reviewed" },
    });
  } catch (touchErr) {
    logError(
      { route: "POST /api/people/[id]/crew-intake-review", step: "touch" },
      touchErr instanceof Error ? touchErr : new Error(String(touchErr)),
    );
  }
  return NextResponse.json({ ok: true });
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
