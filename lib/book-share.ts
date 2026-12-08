/**
 * Production Book share-link helpers (GLM Admin clone, module 3 wave 4B).
 *
 * Share tokens are opaque random strings stored on Project.shareToken.
 * A project has at most one active share token. Regenerating rotates
 * (invalidates the previous URL). Setting shareExpiresAt = null means
 * the link never expires.
 */
import { randomBytes } from "crypto";

export const SHARE_EXPIRY_OPTIONS = {
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
  "90d": 90 * 24 * 60 * 60 * 1000,
  never: null,
} as const;

export type ShareExpiryOption = keyof typeof SHARE_EXPIRY_OPTIONS;

export function generateShareToken(): string {
  // 24 bytes -> 32 URL-safe chars: unguessable, short enough to text
  return randomBytes(24).toString("base64url");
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
 * Build the base URL for share links. Prefer the request origin (the
 * host the admin is actually loaded on: typically the workspace's own
 * custom domain). This avoids picking Vercel's SSO-protected
 * `.vercel.app` URL when a custom domain is attached.
 *
 * Falls through to env vars only if no request is available.
 */
export function siteUrl(request?: Request): string {
  if (request) {
    try {
      const url = new URL(request.url);
      // Honor X-Forwarded-Host when behind a proxy (Vercel sets this).
      const forwardedHost = request.headers.get("x-forwarded-host");
      const forwardedProto =
        request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
      const host = forwardedHost || url.host;
      if (host) return `${forwardedProto}://${host}`;
    } catch {
      /* fall through to env vars */
    }
  }

  if (process.env.NEXT_PUBLIC_SITE_URL) {
    return process.env.NEXT_PUBLIC_SITE_URL;
  }
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "http://localhost:3000";
}

export function buildShareUrl(token: string, request?: Request): string {
  return `${siteUrl(request)}/book/${token}`;
}

export function buildSharePdfUrl(token: string, request?: Request): string {
  return `${siteUrl(request)}/book/${token}/pdf`;
}
