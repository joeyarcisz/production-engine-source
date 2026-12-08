/**
 * Who a deliverable is waiting on, read from its review room: the latest cut,
 * the decision on it, the notes still open on it, and whether a client link is
 * live. The Deliverables list leads with this line instead of the file format,
 * because the question a producer opens the tab with is "who owes whom what".
 *
 * One deliverable can be in several states at once (open notes, an unshared
 * cut, a due date tomorrow). The headline picks one, in this order:
 *   1. overdue          past its due date and not approved or delivered
 *   2. waiting on us    changes requested, notes left open, or a cut not shared
 *   3. waiting on client a cut is out (live link or the client portal) with no decision yet
 *   4. done / idle      approved or delivered, or no cut uploaded yet
 */

export type DeliverableAttentionKind = "overdue" | "ours" | "client" | "done" | "idle";

/** What the list route reports about a deliverable's review room. */
export interface DeliverableReviewSummary {
  /** Highest version number uploaded, or null when no cut exists yet. */
  latestVersion: number | null;
  /** Decision on the latest version: PENDING, APPROVED or REVISION_REQUESTED. */
  latestDecision: string | null;
  /** ISO time the latest version was uploaded. */
  latestUploadedAt: string | null;
  /** Unresolved top-level notes on the latest version (carried notes included once). */
  openNotes: number;
  /** True when at least one review link is published, unexpired and not revoked. */
  hasLiveLink: boolean;
  /** True when the deliverable is shared to the client portal, which opens the same room. */
  inPortal?: boolean;
}

export interface DeliverableAttentionInput {
  status: string;
  dueDate: string | null;
  review?: DeliverableReviewSummary | null;
}

export interface DeliverableAttention {
  kind: DeliverableAttentionKind;
  /** Short sentence for the row, e.g. "Waiting on client: v3 sent Oct 16". */
  headline: string;
  /** Kind of the underlying state when the headline kind is "overdue". */
  underlying: Exclude<DeliverableAttentionKind, "overdue">;
}

const FINISHED_STATUSES = new Set(["APPROVED", "DELIVERED"]);

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function isDeliverableOverdue(dueDate: string | null, status: string, now: Date = new Date()): boolean {
  if (!dueDate || FINISHED_STATUSES.has(status)) return false;
  return new Date(dueDate).getTime() < now.getTime();
}

export function deriveDeliverableAttention(
  input: DeliverableAttentionInput,
  now: Date = new Date(),
): DeliverableAttention {
  const review = input.review;
  const version = review?.latestVersion ?? null;
  const v = version !== null ? `v${version}` : null;

  let underlying: DeliverableAttention["underlying"];
  let headline: string;

  // status is written by the review room on every upload and decision, and a
  // producer can still set it by hand, so a REVISION status outranks an older
  // approval sitting on the cut.
  if (
    FINISHED_STATUSES.has(input.status) ||
    (review?.latestDecision === "APPROVED" && input.status !== "REVISION")
  ) {
    underlying = "done";
    const verb = input.status === "DELIVERED" ? "Delivered" : "Approved";
    headline = v ? `${verb}: ${v}` : verb;
  } else if (input.status === "REVISION" || review?.latestDecision === "REVISION_REQUESTED") {
    underlying = "ours";
    if (review?.latestDecision === "REVISION_REQUESTED" && v) {
      headline = review.openNotes > 0
        ? `Changes requested on ${v}: ${plural(review.openNotes, "note")} to address`
        : `Changes requested on ${v}`;
    } else {
      headline = "Changes requested";
    }
  } else if (!review || version === null) {
    underlying = "idle";
    headline = "No cut uploaded yet";
  } else if (review.openNotes > 0) {
    underlying = "ours";
    headline = `${plural(review.openNotes, "open note")} on ${v}`;
  } else if (!review.hasLiveLink && !review.inPortal) {
    underlying = "ours";
    headline = `${v} uploaded, not shared yet`;
  } else {
    underlying = "client";
    const sent = review.latestUploadedAt ? ` sent ${shortDate(review.latestUploadedAt)}` : " sent";
    headline = `Waiting on client: ${v}${sent}`;
  }

  if (underlying !== "done" && isDeliverableOverdue(input.dueDate, input.status, now)) {
    return { kind: "overdue", headline: `Overdue. ${headline}`, underlying };
  }
  return { kind: underlying, headline, underlying };
}

export interface DeliverablesSummary {
  overdue: number;
  ours: number;
  client: number;
  /** Earliest upcoming due date among deliverables not yet done, ISO, or null. */
  nextDue: string | null;
}

export function summarizeDeliverables(
  items: DeliverableAttentionInput[],
  now: Date = new Date(),
): DeliverablesSummary {
  const summary: DeliverablesSummary = { overdue: 0, ours: 0, client: 0, nextDue: null };
  for (const item of items) {
    const attention = deriveDeliverableAttention(item, now);
    if (attention.kind === "overdue") summary.overdue += 1;
    if (attention.underlying === "ours") summary.ours += 1;
    if (attention.underlying === "client") summary.client += 1;
    if (item.dueDate && attention.underlying !== "done" && new Date(item.dueDate).getTime() >= now.getTime()) {
      if (!summary.nextDue || new Date(item.dueDate).getTime() < new Date(summary.nextDue).getTime()) {
        summary.nextDue = item.dueDate;
      }
    }
  }
  return summary;
}
