import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import {
  expiryFromOption,
  generateShareToken,
  shareStateFor,
  SHARE_EXPIRY_OPTIONS,
  type ShareExpiryOption,
} from "@/lib/share-tokens";

type RouteContext = { params: Promise<{ id: string; planId: string }> };
type SharePlan = {
  id: string;
  shareToken: string | null;
  shareExpiresAt: Date | null;
  shareRevokedAt: Date | null;
};
type Access =
  | { ok: false; response: NextResponse }
  | { ok: true; projectId: string; planId: string; plan: SharePlan };

async function owned(context: RouteContext): Promise<Access> {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return { ok: false, response: auth };
  const { id: projectId, planId } = await context.params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return { ok: false, response: denied };
  const plan = await prisma.cinematographyPlan.findFirst({
    where: { id: planId, tenantId: auth.tenantId, projectId },
    select: {
      id: true,
      shareToken: true,
      shareExpiresAt: true,
      shareRevokedAt: true,
    },
  });
  return plan
    ? { ok: true, projectId, planId, plan }
    : {
        ok: false,
        response: NextResponse.json({ error: "Plan not found" }, { status: 404 }),
      };
}

function shareState(
  record: {
    shareToken: string | null;
    shareExpiresAt: Date | null;
    shareRevokedAt?: Date | null;
  },
  request: Request,
) {
  return shareStateFor(
    "cinematography-plan",
    record.shareRevokedAt
      ? { shareToken: null, shareExpiresAt: null }
      : record,
    request,
  );
}

async function GETInner(request: Request, context: RouteContext) {
  const access = await owned(context);
  if (!access.ok) return access.response;
  return NextResponse.json(shareState(access.plan, request));
}

/**
 * A closed job issues no new link to its shot plan: POST refuses with the same
 * 409 as every other write to it (lib/wrap-access.ts). DELETE stays open,
 * because cutting a client off after close is the safety action, the same line
 * as every share link (lib/share-route-handler.ts).
 */
async function POSTInner(request: Request, context: RouteContext) {
  const access = await owned(context);
  if (!access.ok) return access.response;
  try {
    const closedError = await refuseIfProjectClosed(access.projectId, "issue a new share link");
    if (closedError) return closedError;
    const body = await request.json().catch(() => ({}));
    const requestedExpiry = typeof body.expiry === "string" ? body.expiry : "";
    const expiry: ShareExpiryOption =
      requestedExpiry in SHARE_EXPIRY_OPTIONS
        ? (requestedExpiry as ShareExpiryOption)
        : "30d";
    const updated = await prisma.cinematographyPlan.update({
      where: { id: access.planId },
      data: {
        shareToken: generateShareToken(),
        shareExpiresAt: expiryFromOption(expiry),
        shareRevokedAt: null,
      },
      select: {
        shareToken: true,
        shareExpiresAt: true,
        shareRevokedAt: true,
      },
    });
    return NextResponse.json(shareState(updated, request));
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/cinematography/plans/[planId]/share" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function DELETEInner(request: Request, context: RouteContext) {
  const access = await owned(context);
  if (!access.ok) return access.response;
  // No closed-job refusal, on purpose: revoking stays open (see POSTInner).
  try {
    const updated = await prisma.cinematographyPlan.update({
      where: { id: access.planId },
      data: { shareToken: null, shareExpiresAt: null, shareRevokedAt: new Date() },
      select: {
        shareToken: true,
        shareExpiresAt: true,
        shareRevokedAt: true,
      },
    });
    return NextResponse.json(shareState(updated, request));
  } catch (error) {
    logError(
      { route: "DELETE /api/production/projects/[id]/cinematography/plans/[planId]/share" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
export const DELETE = withTenantRoute(DELETEInner);
