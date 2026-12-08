import { NextResponse } from "next/server";
import { withTenant } from "@/lib/tenant-context";
import { resolveEstimatePortalToken } from "@/lib/public-tokens";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import {
  isEstimateExpired,
  isViewTokenExpired,
  toPublicLineItem,
  categorySubtotals,
} from "@/lib/estimate-portal";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { Events } from "@/lib/analytics-events";
import { trackServerEvent } from "@/lib/server-analytics";

import { toPublicClientNotes, toPublicEstimateTitle } from "@/lib/estimate-portal";
async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const guard = await rateLimitGuard(RATE_LIMITS.estimatePortalRespond);
  if (guard.blocked) return guard.response as NextResponse;

  try {
    const { token } = await params;

    if (!token || token.length !== 64) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }

    const estimate = await prisma.estimate.findFirst({
      where: { viewToken: token },
      include: {
        contact: { select: { name: true } },
        lineItems: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    });

    if (!estimate) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }

    // The viewToken's own expiry is independent of validUntil. Once expired,
    // the link is dead: don't leak any estimate body for an unbounded window.
    if (isViewTokenExpired(estimate.viewTokenExpiresAt)) {
      return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
    }

    // `validUntil` is a date-only column, so expiry is a day comparison in the
    // workspace's zone. This route re-enters scope with `withTenant({ tenantId })`
    // and so carries no stamped zone; read it rather than settle for UTC.
    const expired = isEstimateExpired(estimate.validUntil, {
      timeZone: await getTenantTimeZone(),
    });

    // PostHog: client opened the estimate portal. The viewToken is the
    // anonymous distinctId so repeat opens by the same client coalesce.
    trackServerEvent(
      Events.PUBLIC_ESTIMATE_VIEWED,
      { distinctId: token, tenantId: estimate.tenantId },
      {
        estimateId: estimate.estimateNumber,
        estimateStatus: estimate.status,
        viewMode: estimate.viewMode,
        expired,
      },
    );

    // PE seam: DB stores integer cents (bps for percent lines); the donor
    // portal payload is dollars (percent for percent lines), so divide by
    // 100 once here at the read boundary.
    const donorLineItems = estimate.lineItems.map((li) => ({
      ...li,
      unitRate: li.unitRateCents / 100,
      lineTotal: li.lineTotalCents / 100,
    }));

    return NextResponse.json({
      estimateNumber: estimate.estimateNumber ?? "",
      title: toPublicEstimateTitle(estimate.title),
      status: estimate.status,
      shootDays: estimate.shootDays,
      validUntil: estimate.validUntil,
      clientNotes: toPublicClientNotes(estimate.clientNotes),
      total: estimate.totalCents / 100,
      viewMode: estimate.viewMode,
      clientRespondedAt: estimate.clientRespondedAt,
      contactFirstName: estimate.contact?.name?.split(" ")[0] ?? null,
      expired,
      lineItems:
        estimate.viewMode === "DETAILED"
          ? donorLineItems.map(toPublicLineItem)
          : null,
      categorySubtotals:
        estimate.viewMode === "SUMMARY"
          ? categorySubtotals(donorLineItems)
          : null,
    });
  } catch (error) {
    logError({ route: "GET /api/estimates/public/[token]" }, error);
    return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
  }
}

// PE seam: this is a session-less public surface, so withTenantRoute (which
// scopes off the caller's session, absent for clients, WRONG tenant for a
// signed-in admin opening another workspace's link) cannot provide the scope.
// The token itself names the tenant: resolve it unscoped via the sanctioned
// lib/public-tokens crossing, then run the donor body inside that tenant.
export async function GET(
  request: Request,
  ctx: { params: Promise<{ token: string }> }
) {
  const { token } = await ctx.params;
  const resolved = await resolveEstimatePortalToken(token);
  if (!resolved || resolved.matched !== "viewToken") {
    return NextResponse.json({ error: "Estimate not found" }, { status: 404 });
  }
  return withTenant({ tenantId: resolved.tenantId }, () => GET_inner(request, ctx));
}
