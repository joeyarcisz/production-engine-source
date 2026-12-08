"use client";

import type { TenantStatus } from "@prisma/client";
import PlanChangeControl, { type PlanChangeControlProps } from "@/components/admin/PlanChangeControl";
import { formatSeatLimit } from "@/lib/billing/founding-terms";
import Link from "next/link";
import { useState } from "react";

export interface BillingSettingsProps {
  planName: string;
  status: string;
  currentPeriodEnd: string | null;
  /** The day a cancelled subscription ends, or null when it renews. */
  cancelAt?: string | null;
  /**
   * End of a self-serve free trial, or null.
   *
   * Separate from `currentPeriodEnd`, which is the Stripe subscription period
   * and is null until somebody actually subscribes. A trialing workspace has
   * exactly one of these two and it was the one nothing read.
   */
  trialEndsAt: string | null;
  /**
   * End of the free period a plan chosen during the trial carried over, or
   * null. Passed only while that date is ahead of now, else null: the page
   * decides that, not this component.
   */
  subscriptionTrialEnd?: string | null;
  /**
   * A founder's referral link, passed by the page only while a founding
   * workspace's subscription is still in its free period.
   */
  referralHref?: string | null;
  /**
   * Set only for a workspace granted a founding spot (Tenant.foundingGrantedAt):
   * its referral link. It has no free period for a referral to extend.
   */
  foundingGrantedReferralHref?: string | null;
  hasStripeCustomer: boolean;
  /** A Stripe subscription is on file, so billing changes belong in the portal. */
  hasSubscription: boolean;
  usedSeats: number;
  includedSeats: number;
  extraSeats: number;
  seatLimit: number;
  activeProjectLimit: number | null;
  /** File storage in use against the plan's, worded by the page ("1.2 GB of 5 GB"). */
  storageUsage?: string | null;
  canManage: boolean;
  /** Read-only because it sat idle on Free (lib/billing/free-idle.ts). */
  freeReleased?: boolean;
  /**
   * Set by the page only for a live subscription with add-on seats, which the
   * Stripe portal cannot change: the plans it can move to instead.
   */
  planChange?: Omit<PlanChangeControlProps, "usedSeats"> | null;
}

/** The Status fact on the billing card, in plain words. Typed against the enum so a new status cannot reach the card as a raw word. */
export const BILLING_STATUS_LABELS: Record<TenantStatus, string> = {
  ACTIVE: "Active",
  PAST_DUE: "Past due",
  TRIALING: "Free trial",
  FREE: "Free",
  AWAITING_PAYMENT: "Not paid yet",
  SUSPENDED: "Paused",
  CANCELED: "Canceled",
};

export default function BillingSettings(props: BillingSettingsProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openPortal() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/stripe/portal", { method: "POST" });
      const body = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !body.url) throw new Error(body.error || "Billing management could not be opened.");
      window.location.assign(body.url);
    } catch (portalError) {
      setError(portalError instanceof Error ? portalError.message : "Billing management could not be opened.");
      setPending(false);
    }
  }

  async function reopenOnFree() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/stripe/free-reopen", { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error || "The workspace could not be reopened.");
      window.location.reload();
    } catch (reopenError) {
      setError(reopenError instanceof Error ? reopenError.message : "The workspace could not be reopened.");
      setPending(false);
    }
  }

  return (
    <div className="border border-card-border bg-card p-5">
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
        <BillingFact label="Plan" value={props.planName} />
        <BillingFact label="Status" value={BILLING_STATUS_LABELS[props.status as TenantStatus] ?? props.status.replaceAll("_", " ")} />
        <BillingFact label="Users" value={`${props.usedSeats} / ${formatSeatLimit(props.seatLimit)}`} />
        <BillingFact
          label="Active productions"
          value={props.activeProjectLimit == null ? "Unlimited" : String(props.activeProjectLimit)}
        />
        {props.storageUsage ? <BillingFact label="File storage" value={props.storageUsage} /> : null}
      </div>
      {/* The trial, said in a sentence, because "TRIALING" in a four-column
          grid of facts is a database value rather than an answer to the
          question a producer is asking, which is how long they have got.

          Gated on the STATUS as well as the date. A workspace that trialed and
          then subscribed can still carry a `trialEndsAt`, and printing a past
          date at a paying customer would replace one missing fact with one
          wrong one.

          Deliberately not an alert: no amber, no border, no icon, no
          countdown that changes colour as it runs down. It states a date in
          the same muted register as the seat line under it, and the control
          that acts on it is the Stripe button already below. */}
      {props.status === "TRIALING" && props.trialEndsAt ? (
        <p className="mt-4 text-sm text-chrome">
          This workspace is on a free trial. It ends {props.trialEndsAt}.
        </p>
      ) : null}
      {/* Free is reached by a trial or a subscription ending, so the
          producer needs to hear what it means rather than read the status. */}
      {props.status === "FREE" ? (
        <p className="mt-4 text-sm text-chrome">
          This workspace is on the Free plan. AI runs on credits you buy, and a plan lifts Free&apos;s
          limits and includes AI credits every month.
        </p>
      ) : null}
      {props.freeReleased ? (
        <p className="mt-4 text-sm text-chrome">
          This workspace went read-only after 60 days without a sign-in, which gave its Free spot to
          someone else. Nothing was deleted. Reopen it on Free while Free has room, or choose a plan.
        </p>
      ) : null}
      {/* The status also reads ACTIVE during a Stripe trial that carried a
          plan over from the free trial, so without this line the producer
          cannot see when they will actually be charged. Not shown when a
          cancellation is scheduled: no charge is coming, and the line below
          already says what happens instead. */}
      {props.status === "ACTIVE" && props.subscriptionTrialEnd && !props.cancelAt ? (
        <>
          <p className="mt-4 text-sm text-chrome">
            This plan is free until {props.subscriptionTrialEnd}, when the first charge is made. Until then, AI generation keeps the free trial&apos;s limit.
          </p>
          {props.referralHref ? (
            <p className="mt-4 text-sm text-chrome">
              Each company that claims a founding spot through{" "}
              <a href={props.referralHref} className="font-bold underline underline-offset-2">
                {props.referralHref.replace(/^https?:\/\//, "")}
              </a>{" "}
              adds a month before the first charge.
            </p>
          ) : null}
        </>
      ) : null}
      {props.foundingGrantedReferralHref ? (
        <p className="mt-4 text-sm text-chrome">
          Founding 100: every production company that claims a founding spot through{" "}
          <a href={props.foundingGrantedReferralHref} className="font-bold underline underline-offset-2">
            {props.foundingGrantedReferralHref.replace(/^https?:\/\//, "")}
          </a>{" "}
          gets the same deal.
        </p>
      ) : null}
      {/* A portal cancellation keeps the workspace paid until the period
          ends, so the status still reads ACTIVE. Without this line the
          customer cannot tell their cancel went through. */}
      {props.cancelAt && props.status !== "CANCELED" && props.status !== "FREE" ? (
        <p className="mt-4 text-sm text-chrome">
          This plan is cancelled and ends {props.cancelAt}. Use Manage billing to keep it.
        </p>
      ) : null}
      <p className="mt-4 text-xs text-muted">
        {props.includedSeats} included user{props.includedSeats === 1 ? "" : "s"}
        {props.extraSeats > 0 ? ` + ${props.extraSeats} add-on seat${props.extraSeats === 1 ? "" : "s"}` : ""}
        {props.currentPeriodEnd ? ` · Current period ends ${props.currentPeriodEnd}` : ""}
      </p>
      {props.canManage ? (
        <div className="mt-5 flex flex-wrap gap-3">
          {/* A workspace with no live subscription needs a way to buy one. The
              Stripe portal can change or cancel a subscription but cannot
              start one, so a canceled customer sent only there had no road
              back. It keys off the subscription, not the customer: checkout
              creates the customer before payment, so a trial that opened
              Checkout and closed it has a customer and nothing to manage. */}
          {props.freeReleased ? (
            <button
              type="button"
              onClick={reopenOnFree}
              disabled={pending}
              className="border border-steel px-4 py-2 text-xs font-semibold uppercase text-steel hover:bg-steel hover:text-black disabled:opacity-60"
            >
              {pending ? "Reopening" : "Reopen on Free"}
            </button>
          ) : null}
          {props.status === "CANCELED" || props.status === "FREE" || props.freeReleased || !props.hasSubscription ? (
            <Link
              href="/pricing"
              className="border border-steel px-4 py-2 text-xs font-semibold uppercase text-steel hover:bg-steel hover:text-black"
            >
              Choose a plan
            </Link>
          ) : null}
          {props.hasStripeCustomer ? (
            <button
              type="button"
              onClick={openPortal}
              disabled={pending}
              className="border border-steel px-4 py-2 text-xs font-semibold uppercase text-steel hover:bg-steel hover:text-black disabled:opacity-60"
            >
              {pending ? "Opening billing" : "Manage billing"}
            </button>
          ) : null}
        </div>
      ) : (
        <p className="mt-5 text-xs text-muted">A workspace owner manages subscription changes.</p>
      )}
      {props.canManage && props.planChange ? (
        <PlanChangeControl {...props.planChange} usedSeats={props.usedSeats} />
      ) : null}
      {error ? <p className="mt-4 text-sm text-red-300" role="alert">{error}</p> : null}
    </div>
  );
}

function BillingFact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase text-muted">{label}</p>
      <p className="mt-1 text-sm font-semibold uppercase text-steel">{value}</p>
    </div>
  );
}
