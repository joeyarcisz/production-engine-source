/**
 * No-login links to one project file.
 *
 * CLONE-NOTE (donor link shape deliberately not copied): the donor serves
 * project files from a PUBLIC GET where the file's cuid is the whole
 * capability, and the producer copies that URL out of the address bar. PE's
 * copy of that route is session-gated, and its note said why: the twin had no
 * sanctioned tenant-resolution crossing for ProjectFile, and the no-login
 * share link would return when a public-token seam for project files landed.
 * This is that seam.
 *
 * It is deliberately not the donor's design. A cuid is a database id: it
 * appears in admin URLs and API responses, it cannot expire, it cannot be
 * revoked, and one leaked link is permanent. PE already had the better shape
 * built for company documents, so this mirrors CompanyDocumentShare exactly:
 * 32 random bytes, an optional expiry, a revoke, and a view count. Revoking a
 * link a client forwarded to the wrong person is the whole point, and the
 * donor's version cannot do it without deleting the file.
 *
 * Pure helpers only, so the lifecycle rules are testable without a database or
 * a blob store.
 */
import { randomBytes } from "node:crypto";

export type ProjectFileShareExpiry = "7d" | "30d" | "90d" | "never";

export const PROJECT_FILE_SHARE_EXPIRY_OPTIONS: readonly ProjectFileShareExpiry[] =
  ["7d", "30d", "90d", "never"];

/** 32 random bytes as unpadded base64url, the same mint as the library link. */
export function generateProjectFileShareToken(): string {
  return randomBytes(32).toString("base64url");
}

// 43 characters, with sixteen valid terminal sextets: the low two bits of the
// last character are padding zeros for a 256-bit payload. Shape-checked before
// any query so a garbage path segment never reaches the database.
const TOKEN_RE = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export function isProjectFileShareToken(token: string): boolean {
  return TOKEN_RE.test(token);
}

export function projectFileShareExpiry(
  option: ProjectFileShareExpiry,
  now = new Date(),
): Date | null {
  if (option === "never") return null;
  const days = Number.parseInt(option, 10);
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

export type ProjectFileShareLifecycle = {
  revokedAt: Date | null;
  expiresAt: Date | null;
};

/**
 * Whether a link should still open, and why not when it should not.
 *
 * Expired and revoked are one answer to the person holding the link, because
 * telling them which one it was says something about what the workspace did
 * with a file they no longer have access to.
 */
export function projectFileShareState(
  share: ProjectFileShareLifecycle,
  now = new Date(),
): "open" | "closed" {
  if (share.revokedAt) return "closed";
  if (share.expiresAt && share.expiresAt.getTime() <= now.getTime()) return "closed";
  return "open";
}

/** The path a share link lives at. One place, so the route and the UI agree. */
export function projectFileSharePath(token: string): string {
  return `/f/${token}`;
}
