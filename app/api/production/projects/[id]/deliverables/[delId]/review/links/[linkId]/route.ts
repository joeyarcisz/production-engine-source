// Review space: update, publish, or revoke a review link.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { updateReviewLink, ReviewSpaceError } from "@/lib/review-space-server";
import { reviewLinkState, describeReviewLinkAccess } from "@/lib/review-space";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logError } from "@/lib/logger";

interface LinkPatchBody {
  label?: unknown;
  passphrase?: unknown;
  allowComments?: unknown;
  allowDownload?: unknown;
  expiresAt?: unknown;
  publish?: unknown;
  revoke?: unknown;
}

function parseExpiresAt(value: unknown): { ok: true; value: Date | null | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return { ok: false };
  return { ok: true, value: date };
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string; linkId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const user = await getSessionUserFromRequest();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId, linkId } = await params;

    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const existing = await prisma.reviewLink.findFirst({
      where: { id: linkId, deliverableId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Review link not found" }, { status: 404 });
    }

    const body = (await request.json().catch(() => ({}))) as LinkPatchBody;

    const label = typeof body.label === "string" ? body.label.trim() : undefined;

    let passphrase: string | null | undefined;
    if (body.passphrase !== undefined) {
      if (body.passphrase === null) {
        passphrase = null;
      } else if (typeof body.passphrase !== "string" || body.passphrase.length < 4 || body.passphrase.length > 200) {
        return NextResponse.json(
          { error: "A passphrase must be 4 to 200 characters." },
          { status: 400 },
        );
      } else {
        passphrase = body.passphrase;
      }
    }

    const allowComments = typeof body.allowComments === "boolean" ? body.allowComments : undefined;
    const allowDownload = typeof body.allowDownload === "boolean" ? body.allowDownload : undefined;
    const publish = body.publish === true ? true : undefined;
    const revoke = body.revoke === true ? true : undefined;

    const expires = parseExpiresAt(body.expiresAt);
    if (!expires.ok) {
      return NextResponse.json({ error: "expiresAt must be an ISO date in the future." }, { status: 400 });
    }

    // Revoking stays open on a closed job, like every share link's revoke
    // (lib/share-route-handler.ts): cutting a client off after close is the
    // safety action. Everything else refuses, so a revoke-only patch here
    // drops every other field rather than let a closed job's link be
    // republished, relabeled, re-passphrased or extended.
    const closedRefusal = await refuseIfProjectClosed(id, "publish or change a review link");
    if (closedRefusal && revoke !== true) return closedRefusal;

    const updated = closedRefusal
      ? await updateReviewLink(linkId, { revoke: true })
      : await updateReviewLink(linkId, {
          label,
          passphrase,
          allowComments,
          allowDownload,
          expiresAt: expires.value,
          publish,
          revoke,
        });

    const { passphraseHash, ...rest } = updated;
    const hasPassphrase = Boolean(passphraseHash);
    const state = reviewLinkState(rest);
    const access = describeReviewLinkAccess({
      allowComments: rest.allowComments,
      allowDownload: rest.allowDownload,
      hasPassphrase,
      expiresAt: rest.expiresAt,
    });

    return NextResponse.json({ ...rest, hasPassphrase, state, access });
  } catch (error) {
    if (error instanceof ReviewSpaceError && error.code === "not_found") {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    logError(
      { route: "PATCH /api/production/projects/[id]/deliverables/[delId]/review/links/[linkId]" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
