/**
 * Manage a project budget's public share link.
 *
 * GET    -> current share state (token, expiry, built URL)
 * POST   -> create or rotate the token, optional expiry
 * DELETE -> revoke (token + expiry to null)
 *
 * Same shape and helpers as the production-book share route next door, so the
 * two links behave identically for a producer: rotating replaces the old
 * token, revoking makes every existing link 404, and expiry is an option at
 * mint time rather than a separate setting.
 *
 * What crosses the boundary is not this route's decision. The public page
 * projects the budget through lib/budget-share-view.ts, which names every
 * field it emits.
 *
 * A closed job: POST refuses with the same 409 as every other write to it
 * (lib/wrap-access.ts), and DELETE stays open, because cutting a client off
 * after close is the safety action. The same line as every share link
 * (lib/share-route-handler.ts).
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import {
  expiryFromOption,
  generateShareToken,
  isShareExpired,
  SHARE_EXPIRY_OPTIONS,
  siteUrl,
  type ShareExpiryOption,
} from "@/lib/book-share";

function shareState(
  budget: { shareToken: string | null; shareExpiresAt: Date | null },
  request: Request,
) {
  if (!budget.shareToken) {
    return { enabled: false, token: null, url: null, expiresAt: null, expired: false };
  }
  return {
    enabled: true,
    token: budget.shareToken,
    url: `${siteUrl(request)}/budget/${budget.shareToken}`,
    expiresAt: budget.shareExpiresAt,
    expired: isShareExpired(budget.shareExpiresAt),
  };
}

async function budgetForProject(projectId: string) {
  return prisma.projectBudget.findFirst({
    where: { projectId },
    select: { id: true, shareToken: true, shareExpiresAt: true },
  });
}

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const budget = await budgetForProject(id);
    if (!budget) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(shareState(budget, request));
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/budget/share" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const budget = await budgetForProject(id);
    if (!budget) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const closedError = await refuseIfProjectClosed(id, "issue a new share link");
    if (closedError) return closedError;

    const body = await request.json().catch(() => ({}));
    const expiryOption: ShareExpiryOption =
      body.expiry in SHARE_EXPIRY_OPTIONS ? body.expiry : "30d";

    const updated = await prisma.projectBudget.update({
      where: { id: budget.id },
      data: {
        shareToken: generateShareToken(),
        shareExpiresAt: expiryFromOption(expiryOption),
      },
      select: { shareToken: true, shareExpiresAt: true },
    });
    return NextResponse.json(shareState(updated, request));
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/budget/share" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function DELETE_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const budget = await budgetForProject(id);
    if (!budget) return NextResponse.json({ error: "Not found" }, { status: 404 });
    // No closed-job refusal, on purpose: revoking stays open (file header).

    const updated = await prisma.projectBudget.update({
      where: { id: budget.id },
      data: { shareToken: null, shareExpiresAt: null },
      select: { shareToken: true, shareExpiresAt: true },
    });
    return NextResponse.json(shareState(updated, request));
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/budget/share" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const DELETE = withTenantRoute(DELETE_inner);
