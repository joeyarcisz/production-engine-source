/**
 * Start the scope packet and estimate, then get out of the way.
 *
 * POST /api/scope-engine/briefs/[id]/estimate-draft/start
 *
 * The intake chain used to await the whole run before navigating, so the
 * producer watched a progress list for the length of two model calls with a
 * brief already sitting in the database. This returns 202 as soon as the run is
 * booked, and the producer lands on the brief workspace while it finishes.
 *
 * Brief.status flips to `analyzing` BEFORE the response, not inside the
 * background work. The workspace auto-fires a scope run when it loads a brief
 * at `draft` with no snapshot, so returning while the brief still said `draft`
 * would race the producer's own page into starting a second, duplicate run.
 *
 * The run itself is handed to `runAfter`, which is `after()` on Vercel: the
 * response is already sent, and the function stays alive for the work under
 * this route's maxDuration. If it is killed mid-run the brief stays at
 * `analyzing` until it ages past SCOPE_RUN_MAX_MS, at which point
 * isScopeRunResumable makes the workspace's own start button live again. That
 * is the same recovery an interrupted foreground run already had.
 */
export const maxDuration = 300;

import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { isScopeRunResumable } from "@/lib/project-engine/lifecycle";
import {
  resetBriefAfterFailedEstimateDraft,
  runEstimateDraft,
} from "@/lib/project-engine/estimate-draft-run";
import { runAfter } from "@/lib/run-after";
import { refuseIfBriefProjectClosed } from "@/lib/wrap-access";

const ROUTE = "POST /api/scope-engine/briefs/[id]/estimate-draft/start";

async function POST_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;
  const { id: briefId } = await params;

  try {
    const brief = await prisma.brief.findFirst({
      where: { id: briefId, tenantId: user.tenantId },
      select: {
        id: true,
        status: true,
        updatedAt: true,
        // PE seam: PE's isScopeRunResumable also refuses to call a run
        // resumable once it has produced a snapshot, which the donor's does
        // not, so the guard needs one more column than the donor selected.
        _count: { select: { scopeSnapshots: true } },
      },
    });

    if (!brief) {
      return NextResponse.json({ error: "Brief not found" }, { status: 404 });
    }

    const closedRefusal = await refuseIfBriefProjectClosed(briefId, "draft an estimate");
    if (closedRefusal) return closedRefusal;

    // A run this route booked seconds ago is still going. Starting a second one
    // would burn a duplicate scope packet and estimate against the same brief.
    const alreadyRunning =
      brief.status === "analyzing" &&
      !isScopeRunResumable({
        status: brief.status,
        hasScopeSnapshot: brief._count.scopeSnapshots > 0,
        updatedAt: brief.updatedAt,
      });

    if (alreadyRunning) {
      return NextResponse.json(
        { ok: true, started: false, reason: "already-running" },
        { status: 202 },
      );
    }

    await prisma.brief.update({
      where: { id: briefId },
      data: { status: "analyzing" },
    });

    runAfter(async () => {
      try {
        await runEstimateDraft({ briefId, user });
      } catch (error) {
        logError({ route: `${ROUTE} (background)` }, error);
        // Nobody is watching a response here, so the reset is the only thing
        // that puts the brief back where the producer can act on it.
        await resetBriefAfterFailedEstimateDraft(briefId, ROUTE);
      }
    });

    return NextResponse.json({ ok: true, started: true }, { status: 202 });
  } catch (error) {
    logError({ route: ROUTE }, error);
    return NextResponse.json(
      { error: "The estimate draft could not be started." },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
