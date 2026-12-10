/**
 * The public review surface: GET the meta + review payload a reviewer sees,
 * POST a passphrase to unlock a protected link.
 *
 * No admin session. The token in the URL is the whole capability, same as
 * /api/avail/public/[token]. openReviewLink (lib/review-public.ts) is the one
 * gate every method here goes through.
 */
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { RATE_LIMITS, rateLimitGuard, rateLimitCheckForKey, recordRateLimit } from "@/lib/rate-limit";
import { resolveReviewLinkByToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { loadReview, recordLinkView } from "@/lib/review-space-server";
import { verifyReviewPassphrase, reviewPassphraseProof } from "@/lib/review-space";
import { openReviewLink, resolveReviewLinkOrRespond, reviewCookieName } from "@/lib/review-public";

const PASSPHRASE_COOKIE_MAX_AGE = 7 * 24 * 60 * 60; // 7 days, in seconds

function stripInternalFields(note: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...note };
  delete rest.authorUserId;
  delete rest.reviewLinkId;
  return rest;
}

function sanitizeNotes(notes: Record<string, unknown[]>): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const [versionId, list] of Object.entries(notes)) {
    out[versionId] = list.map((raw) => {
      const note = raw as Record<string, unknown> & { replies?: unknown[] };
      const replies = Array.isArray(note.replies)
        ? note.replies.map((reply) => stripInternalFields(reply as Record<string, unknown>))
        : [];
      return { ...stripInternalFields(note), replies };
    });
  }
  return out;
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const gate = await openReviewLink(token, request);
  if (!gate.ok) return gate.response;
  const { link } = gate;

  return withTenant({ tenantId: link.tenantId }, async () => {
    // One view per opening of the page. The room reloads this route after
    // every note, and those reloads are not views.
    if (request.headers.get("x-review-open") === "1") await recordLinkView(link.id);
    const review = await loadReview(link.deliverableId, { includeInternal: false });
    return NextResponse.json({
      label: link.label,
      allowComments: link.allowComments,
      allowDownload: link.allowDownload,
      expiresAt: link.expiresAt,
      review: { ...review, notes: sanitizeNotes(review.notes as Record<string, unknown[]>) },
    });
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const gate = await resolveReviewLinkOrRespond(token);
  if (!gate.ok) return gate.response;

  const ipGuard = await rateLimitGuard(RATE_LIMITS.reviewPassphrase);
  if (ipGuard.blocked) return ipGuard.response;
  const linkKey = `review_link:${createHash("sha256").update(token).digest("hex")}`;
  const linkGuard = await rateLimitCheckForKey(linkKey, RATE_LIMITS.reviewPassphraseLink);
  if (linkGuard.blocked) return linkGuard.response;

  const body = await request.json().catch(() => ({}));
  const passphrase = typeof body?.passphrase === "string" ? body.passphrase : "";

  const row = await resolveReviewLinkByToken(token);
  const hash = row?.passphraseHash ?? null;

  if (!hash || !(await verifyReviewPassphrase(passphrase, hash))) {
    await recordRateLimit(linkKey, RATE_LIMITS.reviewPassphraseLink.action);
    return NextResponse.json({ error: "That passphrase is not right." }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(reviewCookieName(token), reviewPassphraseProof(token, hash), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: PASSPHRASE_COOKIE_MAX_AGE,
  });
  return response;
}
