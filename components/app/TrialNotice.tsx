import Link from "next/link";
import type { TenantStatus } from "@prisma/client";
import { formatPlanPrice, THE_PLAN } from "@/lib/billing/catalog";

/**
 * The importers' own URL, exported so the gate and the link cannot drift.
 *
 * The layout decides `canImport` by asking `decidePathAccess` about a path,
 * and this component renders a link to a path. While those were two string
 * literals in two files, one could be corrected and the other left behind,
 * and the failure mode is silent: the banner would offer a door the gate
 * never checked. One constant, imported by the caller, removes the question.
 */
export const TRIAL_IMPORT_HREF = "/app/system/import";

/**
 * One line at the top of the workspace for a self-serve trial, or for a new
 * workspace still waiting on its first payment (AWAITING_PAYMENT).
 *
 * It says the two things a new customer needs and nothing else: AI generation
 * is capped until they subscribe, and their real data comes in through the
 * importers. Renders nothing at all for a paid workspace, so the shell is
 * unchanged for every existing customer.
 *
 * `daysLeft` is a prop, not a clock read: reading the current time during
 * render is an impure call, and the shell must render identically for the
 * same inputs. app/app/layout.tsx computes it with lib/billing/trial's
 * trialDaysLeft() and passes it in.
 *
 * All three lines are live. The count is calendar days in the workspace zone,
 * so 0 means the trial ends on today's date and prints for that whole day.
 * null is still a real answer too: a workspace with no trial end date, or one
 * whose date has already passed, gets "Free trial" rather than a countdown the
 * product cannot stand behind.
 */
export function TrialNotice({
  status,
  daysLeft = null,
  canSubscribe = true,
  canImport = true,
  founding = false,
  referralHref = null,
}: {
  /** A founder's referral link, shown while the founding trial runs. */
  referralHref?: string | null;
  /** A Founding 100 trial: the banner names the offer and the founding rate. */
  founding?: boolean;
  status: TenantStatus;
  daysLeft?: number | null;
  /**
   * Whether this member can start checkout. Subscribing happens on /pricing,
   * which is also where Plan & Billing sends a trial workspace, and the
   * checkout route is OWNER-only. Anyone else who followed the link picked a
   * plan and met an error, so they are told who chooses instead.
   */
  canSubscribe?: boolean;
  /**
   * Whether this member can open the importers.
   *
   * The same failure as `canSubscribe`, one element down and with a second
   * requirement on top. /app/system/import is gated to the `system` section
   * AND listed in ADMIN_PATHS, so the section grant alone is not enough: a
   * MEMBER handed `system` is still refused by the workspace-admin half and
   * meets the shell's bare 404, exactly as one holding neither does. That is
   * why the caller asks `decidePathAccess` rather than testing the section --
   * the grant answers half the question, and half an answer is the bug.
   */
  canImport?: boolean;
}) {
  if (status === "AWAITING_PAYMENT") {
    // A new workspace whose first payment has not gone through. Every new
    // account is a paid account, so there is no trial to count down: the line
    // says why nothing can be changed yet and where the plan is chosen.
    return (
      <div
        role="status"
        className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border border-black/25 bg-[#eae3d2] px-4 py-3 text-xs text-[#2a2722]"
      >
        <span className="font-bold uppercase tracking-wide">Not paid yet</span>
        <span>
          Your workspace opens for editing once its first payment goes through. Until
          then you can look around, but nothing can be saved.
        </span>
        {canSubscribe ? (
          <Link href="/pricing" className="font-bold underline underline-offset-2">
            Choose a plan
          </Link>
        ) : (
          <span>The workspace owner chooses the plan.</span>
        )}
      </div>
    );
  }
  if (status !== "TRIALING") return null;

  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border border-black/25 bg-[#eae3d2] px-4 py-3 text-xs text-[#2a2722]"
    >
      <span className="font-bold uppercase tracking-wide">
        {founding ? "Founding 100 · " : ""}
        {daysLeft === null
          ? "Free trial"
          : daysLeft === 0
            ? "Free trial ends today"
            : `Free trial, ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`}
      </span>
      <span>
        {founding
          ? `Every feature and unlimited team seats, free until a client pays you through Production Engine (up to a year). Then ${formatPlanPrice(THE_PLAN.monthlyCents)} a month. AI runs on credits, and the bank feed starts with the first payment.`
          : "Everything works except AI generation, which runs on credits from a paid plan or a credit pack, and the bank feed, which starts with the first payment."}
      </span>
      {canSubscribe ? (
        <Link href="/pricing" className="font-bold underline underline-offset-2">
          Choose a plan
        </Link>
      ) : (
        <span>The workspace owner chooses the plan.</span>
      )}
      {canImport ? (
        <Link
          href={TRIAL_IMPORT_HREF}
          className="font-bold underline underline-offset-2"
        >
          Import your vendors and locations
        </Link>
      ) : (
        <span>An owner or admin imports your vendors and locations.</span>
      )}
      {founding && referralHref ? (
        <span>
          Each company that claims a spot through{" "}
          <a href={referralHref} className="font-bold underline underline-offset-2">
            {referralHref.replace(/^https?:\/\//, "")}
          </a>{" "}
          adds a month to your free run.
        </span>
      ) : null}
    </div>
  );
}
