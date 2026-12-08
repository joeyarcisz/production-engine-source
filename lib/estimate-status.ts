import type { EstimateStatus } from "@prisma/client";

// One source for every EstimateStatus a producer can see, filter by, or set.
//
// The estimate list and the estimate builder each carried their own hardcoded
// copy of the status list, and each copy was short. The list's filter pills
// stopped at ACCEPTED, so a DECLINED, EXPIRED, REVISION_REQUESTED, APPROVED or
// ARCHIVED row was reachable only by scanning "All" and reading raw enum text.
// The builder's <select> omitted REVISION_REQUESTED entirely, so an estimate in
// that state could not be put back into it once the dropdown was touched.
//
// The maps below are keyed `Record<EstimateStatus, ...>`, so adding a value to
// the Prisma enum fails the typecheck until that value has a label, a badge and
// a select style. ESTIMATE_STATUSES is derived from the label map's keys rather
// than written out a second time, so a new value appears in the filter pills on
// its own.
//
// The import is type-only on purpose: these consts are read by "use client"
// components, which must not pull the Prisma runtime into the browser bundle.
// tests/platform/estimate-status-coverage.test.ts imports the real runtime enum
// and asserts this file covers exactly it.

export const ESTIMATE_STATUS_LABELS: Record<EstimateStatus, string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  REVISION_REQUESTED: "Revision requested",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  EXPIRED: "Expired",
  // PE history. Rows still carry these (lib/client-options.ts treats both as a
  // closed estimate), so they need a label and a pill, but a producer cannot
  // choose them in the builder.
  APPROVED: "Approved",
  ARCHIVED: "Archived",
};

// Order is the producer's order: the states an estimate moves through, then the
// terminal ones, then the legacy ones. Object key order for string keys is
// insertion order.
export const ESTIMATE_STATUSES = Object.keys(
  ESTIMATE_STATUS_LABELS,
) as EstimateStatus[];

// Statuses a producer may set from the builder dropdown. The legacy PE values
// are readable but not writable.
export const LEGACY_ESTIMATE_STATUSES: ReadonlySet<string> = new Set<EstimateStatus>([
  "APPROVED",
  "ARCHIVED",
]);

export const SELECTABLE_ESTIMATE_STATUSES = ESTIMATE_STATUSES.filter(
  (status) => !LEGACY_ESTIMATE_STATUSES.has(status),
);

// Badge treatment on the dark estimate list.
export const ESTIMATE_STATUS_BADGE_CLASSES: Record<EstimateStatus, string> = {
  DRAFT: "bg-chrome/20 text-chrome",
  SENT: "bg-blue-500/20 text-blue-400",
  REVISION_REQUESTED: "bg-amber-500/20 text-amber-400",
  ACCEPTED: "bg-green-500/20 text-green-400",
  DECLINED: "bg-red-500/20 text-red-400",
  EXPIRED: "bg-yellow-500/20 text-yellow-400",
  APPROVED: "bg-green-500/20 text-green-400",
  ARCHIVED: "bg-card text-muted",
};

// Treatment for the status <select> on the paper-toned estimate builder.
export const ESTIMATE_STATUS_SELECT_CLASSES: Record<EstimateStatus, string> = {
  DRAFT: "bg-white/10 text-white border-card-border",
  SENT: "bg-black/5 text-blue-700 border-blue-700/40",
  REVISION_REQUESTED: "bg-black/5 text-amber-700 border-amber-700/40",
  ACCEPTED: "bg-black/5 text-green-700 border-green-700/40",
  DECLINED: "bg-black/5 text-red-700 border-red-700/40",
  EXPIRED: "bg-black/5 text-yellow-700 border-yellow-700/40",
  APPROVED: "bg-black/5 text-green-700 border-green-700/40",
  ARCHIVED: "bg-white/10 text-white border-card-border",
};

// Pipeline is work that can still close. ACCEPTED and APPROVED are already won;
// EXPIRED, DECLINED and ARCHIVED are dead.
export const OPEN_ESTIMATE_STATUSES: ReadonlySet<string> = new Set<EstimateStatus>([
  "DRAFT",
  "SENT",
  "REVISION_REQUESTED",
]);

// ── An unread client reply ───────────────────────────────
//
// A reply is not always a decision. lib/estimate-response.ts moves `status` on
// `approve` and on `revise`, but the `comment` branch deliberately leaves it
// alone, because a question is not a change request. What it always writes is
// `clientRespondedAt` plus `responseAcknowledged: false`, and that pair, not
// the status, is the thing a producer has not read yet.
//
// The tone is a discriminant rather than a class string for the same reason
// ESTIMATE_STATUS_BADGE_CLASSES and ESTIMATE_STATUS_SELECT_CLASSES are two
// maps: the dark list and the paper builder render the same fact in different
// palettes, and one shared class string would be wrong on one of them.

export type ClientReplyTone = "positive" | "attention" | "neutral";

/** Whether a row carries a client reply nobody has marked as read. */
export function hasUnreadClientReply(row: {
  clientRespondedAt: string | Date | null;
  responseAcknowledged: boolean;
}): boolean {
  return row.clientRespondedAt !== null && !row.responseAcknowledged;
}

/** What the reply is, in the producer's words. */
export function clientReplyLabel(status: string): string {
  if (status === "ACCEPTED" || status === "APPROVED") return "Client approved";
  if (status === "REVISION_REQUESTED") return "Client requested changes";
  if (status === "DECLINED") return "Client declined";
  // A comment leaves the status where it was, so this is the branch a plain
  // question lands in. It used to read "Client requested changes".
  return "Client replied";
}

/** How loud the reply should read. */
export function clientReplyTone(status: string): ClientReplyTone {
  if (status === "ACCEPTED" || status === "APPROVED") return "positive";
  if (status === "REVISION_REQUESTED" || status === "DECLINED") return "attention";
  return "neutral";
}

function isEstimateStatus(value: string): value is EstimateStatus {
  return Object.prototype.hasOwnProperty.call(ESTIMATE_STATUS_LABELS, value);
}

/** Human label for a status string, falling back to the raw value. */
export function estimateStatusLabel(status: string): string {
  return isEstimateStatus(status) ? ESTIMATE_STATUS_LABELS[status] : status;
}

/** List-badge classes for a status string, falling back to the muted chip. */
export function estimateStatusBadgeClasses(status: string): string {
  return isEstimateStatus(status)
    ? ESTIMATE_STATUS_BADGE_CLASSES[status]
    : "bg-card text-muted";
}

/** Builder-select classes for a status string, falling back to the neutral chip. */
export function estimateStatusSelectClasses(status: string): string {
  return isEstimateStatus(status)
    ? ESTIMATE_STATUS_SELECT_CLASSES[status]
    : "bg-white/10 text-white border-card-border";
}
