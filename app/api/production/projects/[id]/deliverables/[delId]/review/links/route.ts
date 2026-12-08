// Review space: create a draft no-account review link for a deliverable.
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { createReviewLink } from "@/lib/review-space-server";
import { reviewLinkState, describeReviewLinkAccess } from "@/lib/review-space";
import { refuseIfProjectClosed } from "@/lib/wrap-access";
import { logError } from "@/lib/logger";

interface LinkBody {
  label?: unknown;
  passphrase?: unknown;
  allowComments?: unknown;
  allowDownload?: unknown;
  expiresAt?: unknown;
}

function parseExpiresAt(value: unknown): { ok: true; value: Date | null } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) return { ok: false };
  return { ok: true, value: date };
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string; delId: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const user = await getSessionUserFromRequest();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id, delId: deliverableId } = await params;

    const ownershipError = await assertProjectTenant(id, user.tenantId);
    if (ownershipError) return ownershipError;

    const closedRefusal = await refuseIfProjectClosed(id, "issue a new review link");
    if (closedRefusal) return closedRefusal;

    const deliverable = await prisma.deliverable.findFirst({
      where: { id: deliverableId, projectId: id },
      select: { id: true },
    });
    if (!deliverable) {
      return NextResponse.json({ error: "Deliverable not found" }, { status: 404 });
    }

    const body = (await request.json().catch(() => ({}))) as LinkBody;

    const label =
      typeof body.label === "string" && body.label.trim() ? body.label.trim() : undefined;

    let passphrase: string | undefined;
    if (body.passphrase !== undefined && body.passphrase !== null) {
      if (typeof body.passphrase !== "string" || body.passphrase.length < 4 || body.passphrase.length > 200) {
        return NextResponse.json(
          { error: "A passphrase must be 4 to 200 characters." },
          { status: 400 },
        );
      }
      passphrase = body.passphrase;
    }

    const allowComments = typeof body.allowComments === "boolean" ? body.allowComments : undefined;
    const allowDownload = typeof body.allowDownload === "boolean" ? body.allowDownload : undefined;

    const expires = parseExpiresAt(body.expiresAt);
    if (!expires.ok) {
      return NextResponse.json({ error: "expiresAt must be an ISO date in the future." }, { status: 400 });
    }

    const link = await createReviewLink(deliverableId, {
      label,
      passphrase,
      allowComments,
      allowDownload,
      expiresAt: expires.value,
      createdByUserId: user.id,
    });

    const { passphraseHash, ...rest } = link;
    const hasPassphrase = Boolean(passphraseHash);
    const state = reviewLinkState(rest);
    const access = describeReviewLinkAccess({
      allowComments: rest.allowComments,
      allowDownload: rest.allowDownload,
      hasPassphrase,
      expiresAt: rest.expiresAt,
    });

    return NextResponse.json({ ...rest, hasPassphrase, state, access }, { status: 201 });
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/deliverables/[delId]/review/links" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
