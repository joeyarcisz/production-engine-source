/**
 * Shared helpers for the client treatment portal.
 * Mirror of lib/estimate-portal.ts: token generation, expiry math.
 *
 * Treatments and estimates share the same audit-cluster-A share pattern
 * (viewToken + viewTokenExpiresAt). Keeping the helpers in parallel files
 * avoids a circular import and lets each surface evolve independently.
 */
import { randomBytes } from "crypto";

/**
 * Generate a 32-byte hex token (64 chars). Used as the public access token
 * for the client treatment portal. Unguessable, URL-safe.
 */
export function generateTreatmentViewToken(): string {
  return randomBytes(32).toString("hex");
}

/** A freshly-minted treatment link never expires; null means open until revoked. */
export function treatmentViewTokenDefaultExpiry(): Date | null {
  return null;
}

/**
 * Returns true if the treatment viewToken's expiry has passed. Null is
 * treated as not expired so legacy rows with no expiry keep working, which
 * matches the estimate-portal behavior. Admins should rotate stale tokens
 * through the revoke route to set a forward date.
 */
export function isTreatmentViewTokenExpired(
  expiresAt: Date | null
): boolean {
  if (!expiresAt) return false;
  return expiresAt.getTime() < Date.now();
}

/**
 * The read that decides whether a treatment link serves: the token is still on
 * the row and the job is open. Closing a job shuts its client links, and Close
 * and Move to Deleted both stamp Project.deletedAt, so a closed job's link
 * 404s. The token is not cleared, so reopening the job serves it again, like
 * the Book (lib/production-book-loader.ts). The public page and its assets
 * route both read through this, so an image cannot outlive its page.
 */
export function openTreatmentLinkWhere(treatmentId: string, token: string) {
  return { id: treatmentId, viewToken: token, project: { deletedAt: null } };
}
