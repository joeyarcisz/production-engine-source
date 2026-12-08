/**
 * Redaction primitives shared by the event scrubber and the structured logger.
 *
 * Production Engine is a multi-tenant product holding client contacts, crew
 * rates, and financials. Anything that leaves the server for a third-party
 * monitoring destination goes through here first. The rules are deliberately
 * conservative: it is cheaper to lose a debugging detail than to leak a
 * customer's email or a public-link token into someone else's database.
 *
 * Everything in this module is pure and synchronous so it can be proven by
 * unit test against literal fixtures (tests/platform/observability-scrub.test.ts).
 */

export const REDACTED = "[redacted]";

/**
 * Path prefixes whose NEXT segment is an unguessable public token, i.e. a
 * bearer credential. A URL containing one of these is enough to read a client
 * estimate, sign a document, or set a password, so the segment can never
 * appear in an outbound event.
 *
 * This list is not maintained by hand: tests/platform/observability-scrub.test.ts
 * walks app/ for `[token]`-style dynamic segments and fails when a route
 * exists that no entry here covers.
 */
export const TOKEN_PATH_PREFIXES: readonly string[] = [
  "/api/auth/invites",
  "/api/avail/public",
  "/api/calendar/feed",
  "/api/cs/public",
  "/api/doc",
  "/api/estimates/public",
  "/api/portal/download",
  // A production-company bid proposal, opened and decided by whoever holds the
  // token. Same bearer shape as the other /public routes here, and it was
  // reaching the error monitor verbatim.
  "/api/prod-co-bid/public/proposals",
  // The no-account review link. The token is the whole access control.
  "/api/review/public",
  "/api/tc",
  "/api/start",
  "/api/tcs/public",
  "/api/treatment",
  "/api/w9",
  "/avail",
  "/book",
  "/budget",
  "/cinematography-plan",
  "/cs",
  "/d",
  "/e",
  "/estimate/options",
  "/estimate-review",
  "/estimate",
  // One project file, streamed to whoever holds the token. Same bearer shape
  // as /library below.
  "/f",
  // The client invoice pay link. Whoever holds this token can open a Stripe
  // Checkout Session against the invoice, so it is a bearer credential in the
  // same class as /estimate above and must never reach the error monitor.
  "/invoice",
  "/join",
  "/library",
  "/portal/download",
  "/review",
  "/sds",
  "/set-password",
  // Self-serve signup confirmation. The token in this URL is what CREATES a
  // workspace, so anyone holding a monitoring event that quoted it verbatim
  // could redeem the signup themselves.
  "/signup/verify",
  "/sl",
  "/tc",
  "/start",
  "/tcs",
  "/treatment",
  "/w9",
];

/**
 * High-entropy shapes that are credentials wherever they appear: 64-hex public
 * tokens (lib/tokens.ts), UUIDs (W9Request.token), long base64url secrets
 * (MembershipInvite), Stripe keys, bearer values, and database URLs carrying a
 * password. Applied to free text as well as to URLs, because an error message
 * quoting a failed lookup is exactly how a token ends up in a stack trace.
 */
const SECRET_PATTERNS: readonly RegExp[] = [
  // Database / broker connection strings with inline credentials.
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+:[^\s/@]+@[^\s]+/gi,
  // Authorization header values.
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  // Stripe and webhook signing keys.
  /\b(?:sk|pk|rk|whsec)_[A-Za-z0-9]{8,}/g,
  // UUID v1-v8.
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  // 32+ hex run (64-hex public tokens, SHA-256 digests).
  /\b[0-9a-f]{32,}\b/gi,
  // 40+ base64url run (long minted secrets).
  /\b[A-Za-z0-9_-]{40,}\b/g,
];

/** Email addresses. Client and crew contact data is the product's crown jewel. */
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/**
 * Redacts secrets and email addresses out of arbitrary free text. Used on
 * exception messages, log messages, and breadcrumb text, none of which the
 * product controls tightly enough to trust.
 */
export function redactText(value: string): string {
  // Secret shapes run FIRST. A connection string contains something that
  // parses as an email (`user:pass@host`), so running the email rule first
  // would consume the middle of it and leave `postgresql://user:[redacted]/db`
  // standing, which still names the scheme, the role, and the database.
  let out = value;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out.replace(EMAIL_PATTERN, REDACTED);
}

/**
 * Reduces a URL to a safe path: no origin, no query string, no fragment, no
 * credentials, and every public-token segment replaced.
 *
 * The query string is dropped wholesale rather than filtered. Search params in
 * this product carry client names, invoice filters, and date ranges, and there
 * is no allowlist worth trusting.
 */
export function redactUrl(rawUrl: string): string {
  if (typeof rawUrl !== "string" || rawUrl.length === 0) return "";

  let pathname = rawUrl;
  try {
    // Relative URLs need a base; the base is discarded either way.
    const parsed = new URL(rawUrl, "http://localhost");
    pathname = parsed.pathname;
  } catch {
    // Not parseable as a URL. Keep everything before the first ? or #.
    pathname = rawUrl.split(/[?#]/)[0] ?? "";
  }

  return redactPath(pathname);
}

/** Longest first, so /estimate/options wins over /estimate. */
const TOKEN_PREFIXES_BY_DEPTH = [...TOKEN_PATH_PREFIXES].sort(
  (a, b) => b.split("/").length - a.split("/").length || b.length - a.length,
);

/**
 * Replaces public-token and high-entropy segments inside a bare path.
 *
 * Record ids survive on purpose. A Prisma cuid is ~25 base36 characters and
 * matches none of the secret shapes, so /app/clients/clv3x9k2p0001qzab stays
 * readable and an error is still traceable to the row that caused it. Only
 * credentials are removed.
 */
export function redactPath(pathname: string): string {
  if (!pathname.startsWith("/")) return redactText(pathname);

  const segments = pathname.split("/");

  // 1. The declared public-token routes: redact the segment right after the
  //    longest matching prefix.
  for (const prefix of TOKEN_PREFIXES_BY_DEPTH) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      const tokenIndex = prefix.split("/").length;
      if (segments[tokenIndex]) segments[tokenIndex] = REDACTED;
      break;
    }
  }

  // 2. Anything else that carries a secret shape, wherever it sits.
  for (let i = 1; i < segments.length; i += 1) {
    const segment = segments[i];
    if (segment && segment !== REDACTED && redactText(segment) !== segment) {
      segments[i] = REDACTED;
    }
  }

  return segments.join("/");
}
