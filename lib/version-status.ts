import type { VersionStatus } from "@prisma/client";

/**
 * KB 5-rung status ladder for VersionVariant.
 * Forward-only: no backward transitions, no same-state transitions.
 * Per KB line 1097, these labels are never synonyms.
 */
export const VERSION_STATUS_ORDER: VersionStatus[] = [
  "wip",
  "review",
  "finishsafe",
  "releasesafe",
  "delivered",
];

/**
 * Returns true when transitioning `from -> to` is allowed.
 * Forward-only including non-adjacent jumps (e.g. wip -> finishsafe is allowed).
 * Same-state transitions are rejected.
 */
export function canTransitionVersion(
  from: VersionStatus,
  to: VersionStatus,
): boolean {
  const fromIdx = VERSION_STATUS_ORDER.indexOf(from);
  const toIdx = VERSION_STATUS_ORDER.indexOf(to);
  if (fromIdx < 0 || toIdx < 0) return false;
  return toIdx > fromIdx;
}

/**
 * Returns the next status on the ladder, or null if `from` is terminal.
 */
export function nextVersionStatus(from: VersionStatus): VersionStatus | null {
  const idx = VERSION_STATUS_ORDER.indexOf(from);
  if (idx < 0 || idx >= VERSION_STATUS_ORDER.length - 1) return null;
  return VERSION_STATUS_ORDER[idx + 1];
}

/**
 * `delivered` is the terminal state.
 */
export function isTerminal(status: VersionStatus): boolean {
  return status === "delivered";
}
