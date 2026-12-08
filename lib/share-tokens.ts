/**
 * Generic share-link helpers. Works with any Prisma model that has
 * `shareToken` (String? @unique) and `shareExpiresAt` (DateTime?).
 *
 * Abstraction layer so we don't duplicate the Project-specific code
 * from lib/book-share.ts across every doc type.
 */
import { randomBytes } from "crypto";
import { logError } from "@/lib/logger";

export const SHARE_EXPIRY_OPTIONS = {
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  "90d": 90 * 24 * 60 * 60 * 1000,
  never: null,
} as const;

export type ShareExpiryOption = keyof typeof SHARE_EXPIRY_OPTIONS;

export function generateShareToken(): string {
  // 24 bytes → 32 URL-safe chars
  return randomBytes(24).toString("base64url");
}

/**
 * Shape of a share token, so a public route can reject garbage before it
 * touches the database.
 *
 * This lives beside generateShareToken because the two have to agree, and they
 * did not. resolveCinematographyPlanToken gated on isPublicToken, which is the
 * 64-hex shape generatePublicToken mints; a share token is 32 base64url
 * characters and could never match it. Every link the Share Link button
 * produced for a cinematography plan answered 404.
 *
 * The range matches PORTAL_TOKEN_RE in lib/public-tokens.ts, which already
 * accepts base64url share tokens for the estimate portal, so a change to the
 * byte count above cannot silently reintroduce the mismatch.
 */
const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

/** Shape check for an inbound share token (reject before touching the DB). */
export function isShareToken(value: string): boolean {
  return SHARE_TOKEN_PATTERN.test(value);
}

export function expiryFromOption(option: ShareExpiryOption): Date | null {
  const ms = SHARE_EXPIRY_OPTIONS[option];
  return ms == null ? null : new Date(Date.now() + ms);
}

export function isShareExpired(expiresAt: Date | null | undefined): boolean {
  if (!expiresAt) return false;
  return expiresAt.getTime() < Date.now();
}

/**
 * Build a share URL on whatever origin the request came in on. Always prefer
 * the request's host over env vars so share links match the custom domain
 * the admin is loaded on (avoids Vercel SSO-gated .vercel.app URLs).
 */
export function buildShareUrl(
  pathPrefix: string,
  token: string,
  request?: Request,
): string {
  let origin: string | null = null;
  if (request) {
    try {
      const url = new URL(request.url);
      const forwardedHost = request.headers.get("x-forwarded-host");
      const forwardedProto =
        request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
      const host = forwardedHost || url.host;
      if (host) origin = `${forwardedProto}://${host}`;
    } catch {
      /* fall through */
    }
  } else if (process.env.NEXT_PUBLIC_SITE_URL) {
    origin = process.env.NEXT_PUBLIC_SITE_URL;
  } else if (
    process.env.VERCEL_ENV === "production" &&
    process.env.VERCEL_PROJECT_PRODUCTION_URL
  ) {
    origin = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  } else if (process.env.VERCEL_URL) {
    origin = `https://${process.env.VERCEL_URL}`;
  }
  if (!origin) {
    // Loud failure: a cron or background worker called buildShareUrl with no
    // request and no env-var origin configured. Returning a localhost URL
    // silently risks leaking it into an outgoing email, so we surface an
    // obviously-broken sentinel and log so the failure is visible.
    logError(
      { route: "buildShareUrl", pathPrefix },
      new Error(
        "buildShareUrl called without request and no NEXT_PUBLIC_SITE_URL / VERCEL_PROJECT_PRODUCTION_URL / VERCEL_URL configured",
      ),
    );
    origin = "https://configure-NEXT_PUBLIC_SITE_URL.invalid";
  }
  // Normalize pathPrefix: ensure leading slash, no trailing slash
  const prefix = `/${pathPrefix.replace(/^\/+|\/+$/g, "")}`;
  return `${origin}${prefix}/${token}`;
}

export type ShareState = {
  enabled: boolean;
  token: string | null;
  url: string | null;
  expiresAt: Date | null;
  expired: boolean;
};

export function shareStateFor(
  pathPrefix: string,
  record: { shareToken: string | null; shareExpiresAt: Date | null },
  request: Request,
): ShareState {
  if (!record.shareToken) {
    return {
      enabled: false,
      token: null,
      url: null,
      expiresAt: null,
      expired: false,
    };
  }
  return {
    enabled: true,
    token: record.shareToken,
    url: buildShareUrl(pathPrefix, record.shareToken, request),
    expiresAt: record.shareExpiresAt,
    expired: isShareExpired(record.shareExpiresAt),
  };
}
