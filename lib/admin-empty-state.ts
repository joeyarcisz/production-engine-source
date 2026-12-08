/**
 * Emptiness decisions for workspace surfaces, extracted from the components
 * that render them so they can be tested without a browser or a component-test
 * stack.
 *
 * The rules these encode:
 *
 * 1. A section that may be empty at load collapses to a compact strip.
 * 3. A zero-value tile renders only when zero answers a question the producer
 *    is actually asking.
 * 6. A section whose only content is a description of its own future does not
 *    render at all.
 *
 * None of this competes with the walkthrough copy. An empty list here still
 * gets its teaching empty-state, the sentence that says what the surface is
 * for and offers the action that fills it. What gets removed is the row of
 * 3xl numerals reading 0 / 0 / $0 above that sentence, which teaches nothing
 * and reads as a dashboard of a business that isn't there.
 *
 * Every function here is pure. Components import them and render nothing (or a
 * strip) when the function says there is nothing to say.
 */

import { formatCents } from "./money";

export interface AdminTile {
  label: string;
  value: string;
  urgent?: boolean;
  positive?: boolean;
}

/**
 * Rule 3. A header metric strip is a read on a populated queue. Behind an empty
 * queue every tile reads 0 / 0 / $0, which is not information a producer acts
 * on: the page below already says the queue is empty and offers the action that
 * fills it. The strip returns the moment the queue holds a record, because then
 * "0 overdue" is a real answer about real rows.
 */
export function shouldRenderQueueMetrics(recordCount: number): boolean {
  return Number.isFinite(recordCount) && recordCount > 0;
}

/**
 * Rules 3 and 6 for the per-project wrap cockpit, which otherwise renders four
 * full cards with 3xl numerals reading 0 / 0 / "Not run" / $0 on any project
 * that has not wrapped.
 *
 * "Not run" is the strongest case: it is the absence of a billing readiness
 * check, not a finding. A tile appears when its number says something, and when
 * none of them do the caller renders nothing.
 */
export function wrapCockpitTiles(input: {
  highSeverityOpenIssues: number;
  unclosedVendors: number;
  /** null when no readiness snapshot has ever been run for this project. */
  billingReady: boolean | null;
  /** Integer cents, straight off compileAgingSnapshot. */
  totalOutstandingCents: number;
}): AdminTile[] {
  const tiles: AdminTile[] = [];

  if (input.highSeverityOpenIssues > 0) {
    tiles.push({
      label: "High-severity issues",
      value: input.highSeverityOpenIssues.toString(),
      urgent: true,
    });
  }

  if (input.unclosedVendors > 0) {
    tiles.push({
      label: "Unclosed vendors",
      value: input.unclosedVendors.toString(),
      urgent: true,
    });
  }

  // A readiness result that was run is operational either way: "Ready" is the
  // green light to bill, "Not ready yet" is the blocker list. A check that was
  // never run is neither.
  if (input.billingReady === true) {
    tiles.push({ label: "Billing readiness", value: "Ready", positive: true });
  } else if (input.billingReady === false) {
    tiles.push({
      label: "Billing readiness",
      value: "Not ready yet",
      urgent: true,
    });
  }

  if (input.totalOutstandingCents > 0) {
    tiles.push({
      label: "Outstanding",
      value: formatCents(input.totalOutstandingCents),
      urgent: true,
    });
  }

  return tiles;
}

export interface AgingBuckets {
  current: number;
  aging_30: number;
  aging_60: number;
  aging_90: number;
  aging_over: number;
}

export interface AgingTile {
  label: string;
  count: number;
  amountClass: string;
}

const AGING_TILE_SHAPE: ReadonlyArray<{
  label: string;
  key: keyof AgingBuckets;
  amountClass: string;
}> = [
  { label: "Current", key: "current", amountClass: "text-[#3b654d]" },
  { label: "30 days", key: "aging_30", amountClass: "text-[#8a6228]" },
  { label: "60 days", key: "aging_60", amountClass: "text-[#96522a]" },
  { label: "90 days", key: "aging_90", amountClass: "text-red-300" },
  { label: "90+ days", key: "aging_over", amountClass: "text-red-200" },
];

/**
 * Rule 3 for the cross-project collections queue. The five aging buckets are a
 * real read once anything is outstanding: a zero in the 90+ column next to a
 * number in the 30 column is the shape of the problem. With nothing outstanding
 * at all, five cards reading 0 are five cards saying "no receivables", which the
 * list below already says.
 */
export function collectionsAgingTiles(buckets: AgingBuckets): AgingTile[] {
  const anythingOutstanding = AGING_TILE_SHAPE.some(
    (entry) => buckets[entry.key] > 0,
  );
  if (!anythingOutstanding) return [];

  return AGING_TILE_SHAPE.map((entry) => ({
    label: entry.label,
    count: buckets[entry.key],
    amountClass: entry.amountClass,
  }));
}

/**
 * Rules 3 and 6 for the payroll surface.
 *
 * "Crew pay is on track" over an empty database is not a summary, it is an
 * unearned health claim: nothing has been checked because nothing exists. The
 * headline is only allowed to assert health when there is payroll history to
 * assert it about. With no crew invoices and no closeouts at all, there is no
 * headline.
 */
export function payrollStatusHeadline(input: {
  unpaidCrewInvoices: number;
  closeoutsReadyToIssue: number;
  payrollRecords: number;
}): string | null {
  if (input.unpaidCrewInvoices > 0 || input.closeoutsReadyToIssue > 0) {
    return "Crew payments need attention";
  }
  if (input.payrollRecords > 0) return "Crew pay is on track";
  return null;
}

/**
 * Rule 1 for the project members roster. Zero project-scoped members is the
 * normal state (workspace admins and producers already see every project), so
 * the roster collapses to a strip and the Add member section below stays as the
 * workflow entry point.
 */
export function shouldRenderMemberRoster(memberCount: number): boolean {
  return memberCount > 0;
}

/**
 * Generic first-paint predicate, used by sections that fetch their own rows.
 *
 * Those sections tend to compute empty as `!loading && rows.length === 0`. That
 * expression is false while the request is in flight, so a sparse page paints
 * full empty cards on every load and collapses them a moment later. Loading is
 * not "has data", it is "has no data yet", and the default state is collapsed.
 * An unresolved fetch still holds the empty array it started with, so passing
 * the rows through here collapses from paint one.
 *
 * A signal is blank when it is null, undefined, a blank string, the number
 * zero, or an empty array. A section is empty when every signal is blank.
 */
export type EmptySignal = string | number | null | undefined | readonly unknown[];

function isBlank(signal: EmptySignal): boolean {
  if (signal === null || signal === undefined) return true;
  if (typeof signal === "string") return signal.trim().length === 0;
  if (typeof signal === "number") return signal === 0;
  return signal.length === 0;
}

export function sectionIsEmpty(...signals: EmptySignal[]): boolean {
  return signals.every(isBlank);
}
