/**
 * Both kinds of deliverable, for the one workspace surface named after them.
 *
 * THE DEFECT THIS EXISTS TO FIX
 * `/app/production/deliverables` read `InfluencerDeliverable` only. That model
 * hangs off `ProjectCast`: the social posts a creator is contracted to
 * publish, with platforms, go-live dates, promo codes and reach. A project's
 * OWN deliverables are a different table, `Deliverable`, hanging off
 * `Project`: the cuts, masters and review rounds the client is owed, and the
 * rows the client portal reviews. A brand-new workspace is seeded with two of
 * the second kind and none of the first, so the page named Deliverables
 * answered "No deliverables found." while the seeded project had two.
 *
 * WHY A SIBLING ROUTE AND NOT A CHANGE TO THE PARENT
 * `GET /api/production/deliverables` returns a bare creator array and
 * app/app/production/projects/[id]/tabs/CastTab.tsx consumes exactly that
 * shape. Widening the parent would break a live caller, so the parent keeps
 * its contract and this route returns both kinds, each labelled by source.
 *
 * `all` sits beside `[id]` the way `overdue-count` already does: Next resolves
 * the static segment first, and no cuid is ever the literal string "all".
 */
import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { loadDeliverablesWorkspace } from "./query";

async function GET_inner() {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    return NextResponse.json(await loadDeliverablesWorkspace());
  } catch (error) {
    logError({ route: "GET /api/production/deliverables/all" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the body runs inside the tenant scope (lib/route-tenant).
export const GET = withTenantRoute(GET_inner);
