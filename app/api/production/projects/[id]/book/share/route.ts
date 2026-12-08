/**
 * Manage a project's production-book share link (GLM Admin clone, module 3
 * wave 4B).
 *
 * GET    -> return current share state (token, expiry, built URLs)
 * POST   -> create or rotate the token, optional expiry
 * DELETE -> revoke (set token + expiry to null)
 *
 * PE seam: the donor gated this on its admin session cookie; the twin uses
 * the standard authorizeRequest gate inside the withTenantRoute scope like
 * every other cloned route.
 *
 * A closed job: POST refuses with the same 409 as every other write to it
 * (lib/wrap-access.ts), because closing a job shuts its client links and the
 * Book cover hides Share until the job is reopened. GET and DELETE find a
 * closed job, so its link can still be read and revoked. The public page
 * (app/book/[token]) 404s while the job is closed, but the token is not
 * cleared, so reopening would serve it again. Revoking on a closed job is how a
 * producer makes sure it never does, the same line as every share link
 * (lib/share-route-handler.ts).
 */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import {
  buildShareUrl,
  buildSharePdfUrl,
  expiryFromOption,
  generateShareToken,
  isShareExpired,
  SHARE_EXPIRY_OPTIONS,
  type ShareExpiryOption,
} from "@/lib/book-share";

function shareState(
  project: {
    shareToken: string | null;
    shareExpiresAt: Date | null;
  },
  request: Request,
) {
  if (!project.shareToken) {
    return { enabled: false, token: null, url: null, pdfUrl: null, expiresAt: null, expired: false };
  }
  const expired = isShareExpired(project.shareExpiresAt);
  return {
    enabled: true,
    token: project.shareToken,
    url: buildShareUrl(project.shareToken, request),
    pdfUrl: buildSharePdfUrl(project.shareToken, request),
    expiresAt: project.shareExpiresAt,
    expired,
  };
}

async function GET_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const project = await prisma.project.findFirst({
      where: { id },
      select: { shareToken: true, shareExpiresAt: true },
    });
    if (!project) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    return NextResponse.json(shareState(project, request));
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/book/share" }, error);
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
    const owned = await prisma.project.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const closedError = await refuseIfProjectClosed(id, "issue a new share link");
    if (closedError) return closedError;
    const body = await request.json().catch(() => ({}));
    const expiryOption: ShareExpiryOption = body.expiry in SHARE_EXPIRY_OPTIONS
      ? body.expiry
      : "30d";

    const shareToken = generateShareToken();
    const shareExpiresAt = expiryFromOption(expiryOption);

    const updated = await prisma.project.update({
      where: { id },
      data: { shareToken, shareExpiresAt },
      select: { shareToken: true, shareExpiresAt: true },
    });

    return NextResponse.json(shareState(updated, request));
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/book/share" }, error);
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
    const owned = await prisma.project.findFirst({
      where: { id },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // No closed-job refusal, on purpose: revoking stays open (file header).
    const updated = await prisma.project.update({
      where: { id },
      data: { shareToken: null, shareExpiresAt: null },
      select: { shareToken: true, shareExpiresAt: true },
    });
    return NextResponse.json(shareState(updated, request));
  } catch (error) {
    logError({ route: "DELETE /api/production/projects/[id]/book/share" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
export const DELETE = withTenantRoute(DELETE_inner);
