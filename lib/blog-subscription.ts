import { createHmac, timingSafeEqual } from "node:crypto";
import { getSessionSecret } from "@/lib/session-token";

/**
 * Consent for the blog broadcast, at both ends.
 *
 * ── The defect ──
 * `POST /api/blog/notify` mails a published post to every Contact carrying
 * `blogSubscriber: true`. That is commercial email. Nothing in Production
 * Engine ever set that flag, nothing ever cleared it, and the message carried
 * no way out: no unsubscribe link, no postal address. The blog manager still
 * showed a subscriber count and a Notify button, and `RATE_LIMITS.blogSubscribe`
 * had been sitting in lib/rate-limit.ts with no route behind it. The donor has
 * `/subscribe` and `/unsubscribe`; PE dropped both and kept the broadcast.
 *
 * A workspace whose contacts carry the flag (a donor export, a hand-run SQL
 * update) pressed Notify and sent mail a recipient could not stop. This module
 * is the missing half.
 *
 * ── Why the token is derived, not stored ──
 * A stored token would mean a Contact column and a mint step, and legacy rows
 * already carrying `blogSubscriber` would have no token until something wrote
 * one. An HMAC over the contact id needs neither: every subscriber, including
 * one flagged years ago, has a working link the moment this ships. The same
 * reasoning as the signed state in lib/quickbooks.ts.
 *
 * The signature covers the TENANT as well as the contact. Contact ids are cuids
 * and not guessable, but binding the tenant means a token minted for one
 * workspace cannot be replayed against a row that later moves, and it makes the
 * unsubscribe route's tenant scope a check rather than a lookup.
 *
 * ── Why unsubscribing is a POST ──
 * Mail scanners and link-preview bots fetch every URL in a message. A GET that
 * cleared the flag would unsubscribe people who never clicked, so the link
 * opens a page with a button and the mutation is a POST. `verify` is used by
 * both: the page to name who it is about, the route to act.
 */

/**
 * Purpose label, so a blog token can never be confused with a session one.
 *
 * The key itself comes from getSessionSecret rather than a second read of the
 * env var: it already enforces the 32-character minimum, and refusing beats
 * minting links signed with something weak. No deployment that can serve a
 * signed-in page is missing it.
 */
const TOKEN_PURPOSE = "blog-unsubscribe:v1";

function sign(tenantId: string, contactId: string): string {
  return createHmac("sha256", getSessionSecret())
    .update(`${TOKEN_PURPOSE}:${tenantId}:${contactId}`)
    .digest("base64url");
}

/** The opt-out token for one subscriber, safe to put in a URL. */
export function blogUnsubscribeToken(tenantId: string, contactId: string): string {
  return `${contactId}.${sign(tenantId, contactId)}`;
}

/**
 * The contact a token names, or null.
 *
 * Returns the id rather than a row so the caller keeps the database read inside
 * its own tenant scope.
 */
export function readBlogUnsubscribeToken(
  tenantId: string,
  token: string,
): string | null {
  const separator = token.lastIndexOf(".");
  if (separator <= 0) return null;
  const contactId = token.slice(0, separator);
  const provided = token.slice(separator + 1);
  const expected = sign(tenantId, contactId);

  // Length has to match before timingSafeEqual, which throws on a mismatch.
  const providedBytes = Buffer.from(provided);
  const expectedBytes = Buffer.from(expected);
  if (providedBytes.length !== expectedBytes.length) return null;
  return timingSafeEqual(providedBytes, expectedBytes) ? contactId : null;
}

/** Absolute link for the footer of a broadcast. */
export function blogUnsubscribeUrl(
  siteUrl: string,
  tenantSlug: string,
  token: string,
): string {
  const base = siteUrl.replace(/\/$/, "");
  return `${base}/unsubscribe/${encodeURIComponent(tenantSlug)}?token=${encodeURIComponent(token)}`;
}

/**
 * Enough of an address to print, or null.
 *
 * Deliberately not a format check. A postal address is not a shape this code
 * can validate across countries, and a workspace that types something real but
 * unusual must not be blocked from mailing its own subscribers.
 */
export function usableMailingAddress(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}
