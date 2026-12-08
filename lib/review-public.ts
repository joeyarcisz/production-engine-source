import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "./prisma";
import { resolveReviewLinkByToken } from "./public-tokens";
import { resolveReviewLink, type ResolvedReviewLink } from "./review-space-server";
import { reviewPassphraseProof } from "./review-space";
import { withTenant } from "./tenant-context";

/**
 * The one gate every public review route enters through: resolve the token,
 * answer the same 404 for a link that does not exist, was never published,
 * was turned off (so a draft is indistinguishable from nothing), or belongs
 * to a job that is closed, answer 410 for one that ran out, and require the
 * passphrase cookie when the link has one. A caller that gets `{ ok: true }`
 * back still has to enter `withTenant(link.tenantId, ...)` itself before
 * touching anything.
 */
export function reviewCookieName(token: string): string {
  return `pe_review_${token.slice(0, 16)}`;
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function notFoundResponse(): Response {
  return NextResponse.json({ error: "This review link does not exist." }, { status: 404 });
}

function expiredResponse(): Response {
  return NextResponse.json({ error: "This review link has expired." }, { status: 410 });
}

/** Wrap's Close and Delete both stamp project.deletedAt and leave the link's
 *  token alone, so a closed job's link answers the same 404 as a revoked one
 *  and comes back unchanged on Reopen, like the Book, budget and plan pages. */
async function jobIsOpen(link: { tenantId: string; deliverableId: string }): Promise<boolean> {
  const deliverable = await withTenant({ tenantId: link.tenantId }, () =>
    prisma.deliverable.findFirst({
      where: { id: link.deliverableId, project: { deletedAt: null } },
      select: { id: true },
    }),
  );
  return deliverable !== null;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

/**
 * Resolve the token and apply the 404/410 rules only. Used both by
 * openReviewLink (which also checks the passphrase cookie) and by the
 * passphrase-unlock route, which must resolve the link before any cookie
 * could exist.
 */
export async function resolveReviewLinkOrRespond(
  token: string,
): Promise<{ ok: true; resolved: ResolvedReviewLink } | { ok: false; response: Response }> {
  const resolved = await resolveReviewLink(token);
  if (!resolved || resolved.state === "draft" || resolved.state === "revoked") {
    return { ok: false, response: notFoundResponse() };
  }
  if (resolved.state === "expired") {
    return { ok: false, response: expiredResponse() };
  }
  if (!(await jobIsOpen(resolved.link))) {
    return { ok: false, response: notFoundResponse() };
  }
  return { ok: true, resolved };
}

/** The stored hash for a token, fetched the same exact-token way
 *  resolveReviewLink does. ResolvedReviewLink deliberately does not carry the
 *  hash, so the passphrase check re-reads it here rather than exposing it to
 *  every route. */
async function passphraseHashFor(token: string): Promise<string | null> {
  const row = await resolveReviewLinkByToken(token);
  return row?.passphraseHash ?? null;
}

export async function openReviewLink(
  token: string,
  request: Request,
): Promise<{ ok: true; link: ResolvedReviewLink["link"] } | { ok: false; response: Response }> {
  const gate = await resolveReviewLinkOrRespond(token);
  if (!gate.ok) return gate;
  const { link } = gate.resolved;

  if (link.hasPassphrase) {
    const cookie = readCookie(request, reviewCookieName(token));
    const hash = await passphraseHashFor(token);
    const proof = hash ? reviewPassphraseProof(token, hash) : null;
    if (!cookie || !proof || !constantTimeEqual(cookie, proof)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "passphrase_required", label: link.label },
          { status: 401 },
        ),
      };
    }
  }

  return { ok: true, link };
}
