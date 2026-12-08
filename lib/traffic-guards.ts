/**
 * What a Traffic edit or delete is allowed to do, as pure functions.
 *
 * The six Traffic resources below could be created and never touched again, so
 * a typo in an Ad-ID or a delivery destination was permanent. Adding the write
 * paths is the easy half. The hard half is that four of the six sit underneath
 * something that already read them, so a plain `delete` would retract a fact
 * the rest of the product had already acted on:
 *
 *   - a TrafficPackage is pointed at by DeliveryReceipt rows through an
 *     `onDelete: Restrict` foreign key;
 *   - an approved LegalCopyVariant is what lib/release-readiness.ts read when
 *     it let a version out of `finishsafe`;
 *   - a RightsWindow owns ExpirationEvent rows through an `onDelete: Cascade`
 *     foreign key, and some of those carry a named producer's acknowledgment;
 *   - a DeliveryReceipt is what promoted its VersionVariant to `delivered` in
 *     the first place (POST /api/traffic/receipts).
 *
 * The rules live here rather than inline in the route handlers so they can be
 * checked against a table of cases without standing up a database, and so the
 * confirmation UI can state the SAME consequence the server is about to
 * enforce instead of guessing at it.
 *
 * Wording note: every `reason` is written to be shown to a producer verbatim,
 * so it names the blocker and the next move rather than describing a
 * constraint violation.
 */

import type { VersionStatus } from "@prisma/client";
import { VERSION_STATUS_LABELS } from "@/lib/version-matrix";

/** A refusal, or permission to proceed. `reason` is caller-facing copy. */
export interface GuardVerdict {
  blocked: boolean;
  reason: string | null;
}

const ALLOWED: GuardVerdict = { blocked: false, reason: null };

/** Version states in which a release has already been claimed to the outside. */
function isReleased(status: VersionStatus): boolean {
  return status === "releasesafe" || status === "delivered";
}

/**
 * TrafficPackage delete.
 *
 * The database already refuses this: DeliveryReceipt.trafficPackage is
 * `onDelete: Restrict`, so Prisma raises P2003. Answering that as a 500, or
 * catching it and saying "could not delete", tells the producer nothing. The
 * count is the whole answer, so read it first and name it.
 *
 * Deliberately NOT a cascade. Deleting the receipts along with the package
 * would destroy the confirmation tokens a network gave us, which is the only
 * evidence the spot ever shipped.
 */
export function packageDeleteBlock(input: {
  receiptCount: number;
  destination: string;
}): GuardVerdict {
  if (input.receiptCount === 0) return ALLOWED;
  return {
    blocked: true,
    reason:
      `This package has ${input.receiptCount} delivery confirmation` +
      `${input.receiptCount === 1 ? "" : "s"} on it. Delete the confirmation` +
      `${input.receiptCount === 1 ? "" : "s"} first if the delivery to ` +
      `${input.destination} did not happen.`,
  };
}

/**
 * TrafficPackage edit, destination field only.
 *
 * DeliveryReceipt keeps its OWN copy of `destination`, written at the moment
 * of delivery. Renaming the package afterwards leaves the two disagreeing, and
 * the receipt is the one with the confirmation token, so the package would be
 * the lie. Every other field on the package is still editable while receipts
 * exist; only the destination is frozen by them.
 */
export function packageDestinationEditBlock(input: {
  receiptCount: number;
  currentDestination: string;
  nextDestination: string | undefined;
}): GuardVerdict {
  if (input.nextDestination === undefined) return ALLOWED;
  if (input.nextDestination === input.currentDestination) return ALLOWED;
  if (input.receiptCount === 0) return ALLOWED;
  return {
    blocked: true,
    reason:
      `${input.receiptCount} delivery confirmation` +
      `${input.receiptCount === 1 ? " records" : "s record"} this package as ` +
      `${input.currentDestination}. Open a new package for ` +
      `${input.nextDestination} rather than renaming the one already delivered.`,
  };
}

/**
 * LegalCopyVariant delete.
 *
 * lib/release-readiness.ts calls a version blocked when legal copies exist and
 * none is approved, and POST /api/traffic/versions/[id]/advance reads that to
 * decide whether `finishsafe` may become `releasesafe`. So the approved row is
 * load-bearing: deleting the last approved one on a version that already got
 * out would silently withdraw the approval that let it out, and nothing on
 * screen would change.
 *
 * A version still in `wip`, `review` or `finishsafe` has not made a claim
 * anyone can rely on yet, so its legal copy stays freely deletable.
 */
export function legalCopyDeleteBlock(input: {
  approved: boolean;
  versionStatus: VersionStatus;
  otherApprovedOnVersion: number;
  versionLabel: string;
}): GuardVerdict {
  if (!input.approved) return ALLOWED;
  if (!isReleased(input.versionStatus)) return ALLOWED;
  if (input.otherApprovedOnVersion > 0) return ALLOWED;
  return {
    blocked: true,
    reason:
      `These are the only approved legal supers on ${input.versionLabel}, and that ` +
      `version is already ${VERSION_STATUS_LABELS[input.versionStatus]}. Approve a replacement first, ` +
      `or withdraw this approval, so the release is not left resting on supers ` +
      `nobody signed off.`,
  };
}

/**
 * LegalCopyVariant edit of the approved text.
 *
 * Editing `bodyText` after approval changes what was approved without changing
 * the fact that it reads as approved. Rather than refuse the edit (a typo in a
 * disclaimer is exactly what this route exists to fix), the approval is
 * withdrawn along with it and the caller is told. Re-approving is one PATCH
 * away.
 */
export function legalCopyEditWithdrawsApproval(input: {
  approved: boolean;
  nextBodyText: string | undefined;
  currentBodyText: string;
  /** An explicit approval change in the same PATCH wins over the implicit one. */
  approvalExplicitlySet: boolean;
}): boolean {
  if (!input.approved) return false;
  if (input.approvalExplicitlySet) return false;
  if (input.nextBodyText === undefined) return false;
  return input.nextBodyText !== input.currentBodyText;
}

/**
 * RightsWindow delete.
 *
 * ExpirationEvent.rightsWindow is `onDelete: Cascade`, so the window takes its
 * lookahead events with it. Most of the time that is right: the events are
 * derived from the window's end date and mean nothing without it.
 *
 * The exception is an event somebody ACKNOWLEDGED. POST
 * /api/traffic/expiration-events/[id]/acknowledge stamps `acknowledgedAt` and
 * `acknowledgedByUserId`, a named person saying they saw the rights on this
 * asset were about to lapse and handled it. There is no `deletedAt` column on
 * either table, so a cascade erases that signature with no trace. Refuse, and
 * say whose record is at stake.
 *
 * A window nobody has acknowledged (the mistyped-territory case this route
 * exists for) deletes normally, and the caller is told how many pending
 * lookahead events go with it before they confirm.
 */
export function rightsWindowDeleteBlock(input: {
  acknowledgedEventCount: number;
  mediaScope: string;
  territory: string;
}): GuardVerdict {
  if (input.acknowledgedEventCount === 0) return ALLOWED;
  return {
    blocked: true,
    reason:
      `${input.acknowledgedEventCount} expiration alert` +
      `${input.acknowledgedEventCount === 1 ? " on" : "s on"} this ` +
      `${input.mediaScope} / ${input.territory} window ` +
      `${input.acknowledgedEventCount === 1 ? "has" : "have"} been ` +
      `acknowledged by name. Deleting the window would erase that record. ` +
      `Correct the dates instead, or ask an owner to remove it deliberately.`,
  };
}

/**
 * What a RightsWindow edit does to its lookahead events.
 *
 * Moving `endsAt` invalidates every un-fired lookahead, because each one is
 * "N days before the end". Regenerating them all would also throw away fired
 * and acknowledged history, so only the untouched ones are replaced.
 */
export const RIGHTS_LOOKAHEAD_DAYS = [60, 30, 7] as const;

export function rightsWindowLookaheadRebuild(input: {
  currentEndsAt: Date;
  nextEndsAt: Date | undefined;
}): boolean {
  if (input.nextEndsAt === undefined) return false;
  return input.nextEndsAt.getTime() !== input.currentEndsAt.getTime();
}

/**
 * DeliveryReceipt delete.
 *
 * The receipt is a leaf (nothing points at it), so nothing is orphaned. The
 * honesty problem runs the other way: creating it is what moved the
 * VersionVariant from `releasesafe` to `delivered` (POST
 * /api/traffic/receipts), and lib/version-status.ts is forward-only, so
 * nothing else in the product can move it back.
 *
 * Deleting the receipt and leaving the version reading `delivered` would state
 * that an asset shipped with nothing behind the claim.
 * lib/release-readiness.ts already calls that state out as a warning, which is
 * the tell that it is a state the product knows is wrong.
 *
 * So the delete undoes exactly what the create did, and no more:
 *   - only when the version reads `delivered`, and
 *   - only when this was the last receipt anywhere under that version.
 * A version that still has another receipt keeps `delivered` honestly. A
 * version a producer walked to `delivered` some other way is left alone,
 * because this receipt is not what put it there.
 *
 * This rollback is the one side effect in the module that is not refusable,
 * so both the confirmation dialog and the response name it explicitly.
 */
export interface ReceiptDeleteEffect {
  /** Status to write back onto the version, or null to leave it alone. */
  rollsBackVersionTo: VersionStatus | null;
  /** Caller-facing sentence, shown before the click and returned after it. */
  note: string;
}

export function receiptDeleteEffect(input: {
  versionStatus: VersionStatus;
  /** Receipts left under the SAME version once this one is gone. */
  remainingReceiptsOnVersion: number;
  versionLabel: string;
  destination: string;
}): ReceiptDeleteEffect {
  if (
    input.versionStatus === "delivered" &&
    input.remainingReceiptsOnVersion === 0
  ) {
    return {
      rollsBackVersionTo: "releasesafe",
      note:
        `This is the last delivery confirmation on ${input.versionLabel}. Deleting ` +
        `it moves that version from Delivered back to Cleared to deliver, because ` +
        `logging this confirmation is what marked it Delivered.`,
    };
  }
  if (input.versionStatus === "delivered") {
    return {
      rollsBackVersionTo: null,
      note:
        `${input.versionLabel} stays Delivered: ` +
        `${input.remainingReceiptsOnVersion} other delivery confirmation` +
        `${input.remainingReceiptsOnVersion === 1 ? "" : "s"} still stand` +
        `${input.remainingReceiptsOnVersion === 1 ? "s" : ""} behind it.`,
    };
  }
  return {
    rollsBackVersionTo: null,
    note:
      `Removes the ${input.destination} delivery record. ` +
      `${input.versionLabel} is ${VERSION_STATUS_LABELS[input.versionStatus]} and is not affected.`,
  };
}

/**
 * AssetIdentifier and LocalizationVariant have no delete guard on purpose.
 *
 * Both are leaves: nothing holds a foreign key onto them, and no derived
 * calculation reads them. lib/release-readiness.ts does not consult either,
 * and neither can move a version or a deliverable. A wrong Ad-ID or a
 * duplicate subtitle row is exactly the kind of typo this work exists to
 * clear, so they delete on confirmation with no refusal path.
 *
 * Recorded here rather than left as an absence so the next reader can tell a
 * decision from an oversight.
 */
export const UNGUARDED_TRAFFIC_DELETES = [
  "AssetIdentifier",
  "LocalizationVariant",
] as const;
